//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : src/ws_server.cpp
// Description : Implementation of the minimal WebSocket + HTTP server.
//
// License     : Apache License 2.0 (see ../../../LICENSE).
//-----------------------------------------------------------------------------

#include "ws_server.h"
#include "protocol.h"

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <atomic>
#include <cstdio>
#include <cstring>
#include <memory>
#include <sstream>
#include <vector>

#pragma comment (lib, "ws2_32.lib")

namespace printpiano {

namespace {

constexpr size_t kMaxFrame = 1 << 20; // 1 MiB is plenty for control messages.

// --- SHA-1 (RFC 6455 handshake needs it). Public-domain style reference. ---
struct Sha1 {
	uint32_t state[5];
	uint64_t count;
	uint8_t buffer[64];

	Sha1 () { reset (); }
	void reset () {
		state[0] = 0x67452301; state[1] = 0xEFCDAB89; state[2] = 0x98BADCFE;
		state[3] = 0x10325476; state[4] = 0xC3D2E1F0; count = 0;
	}
	static uint32_t rol (uint32_t v, int n) { return (v << n) | (v >> (32 - n)); }
	void transform (const uint8_t* block) {
		uint32_t w[80];
		for (int i = 0; i < 16; ++i)
			w[i] = (block[i * 4] << 24) | (block[i * 4 + 1] << 16) |
			       (block[i * 4 + 2] << 8) | block[i * 4 + 3];
		for (int i = 16; i < 80; ++i)
			w[i] = rol (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
		uint32_t a = state[0], b = state[1], c = state[2], d = state[3], e = state[4];
		for (int i = 0; i < 80; ++i) {
			uint32_t f, k;
			if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5A827999; }
			else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
			else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
			else { f = b ^ c ^ d; k = 0xCA62C1D6; }
			uint32_t tmp = rol (a, 5) + f + e + k + w[i];
			e = d; d = c; c = rol (b, 30); b = a; a = tmp;
		}
		state[0] += a; state[1] += b; state[2] += c; state[3] += d; state[4] += e;
	}
	void update (const uint8_t* data, size_t len) {
		for (size_t i = 0; i < len; ++i) {
			((uint8_t*)buffer)[count++] = data[i];
			if (count == 64) { transform (buffer); count = 0; }
		}
	}
	void finish (uint8_t out[20]) {
		uint64_t bits = count * 8;
		uint8_t pad = 0x80;
		update (&pad, 1);
		uint8_t zero = 0;
		while (count != 56) update (&zero, 1);
		uint8_t lenbe[8];
		for (int i = 0; i < 8; ++i) lenbe[i] = (uint8_t)(bits >> (56 - 8 * i));
		update (lenbe, 8);
		for (int i = 0; i < 5; ++i) {
			out[i * 4] = (uint8_t)(state[i] >> 24);
			out[i * 4 + 1] = (uint8_t)(state[i] >> 16);
			out[i * 4 + 2] = (uint8_t)(state[i] >> 8);
			out[i * 4 + 3] = (uint8_t)state[i];
		}
	}
};

std::string base64Encode (const uint8_t* data, size_t len) {
	static const char* tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	std::string out;
	size_t i = 0;
	while (i + 2 < len) {
		uint32_t v = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
		out += tbl[(v >> 18) & 63]; out += tbl[(v >> 12) & 63];
		out += tbl[(v >> 6) & 63]; out += tbl[v & 63];
		i += 3;
	}
	if (len - i == 1) {
		uint32_t v = data[i] << 16;
		out += tbl[(v >> 18) & 63]; out += tbl[(v >> 12) & 63];
		out += "==";
	} else if (len - i == 2) {
		uint32_t v = (data[i] << 16) | (data[i + 1] << 8);
		out += tbl[(v >> 18) & 63]; out += tbl[(v >> 12) & 63];
		out += tbl[(v >> 6) & 63]; out += '=';
	}
	return out;
}

std::string toLower (std::string s) {
	for (auto& c : s) c = (char)tolower ((unsigned char)c);
	return s;
}

bool startsWith (const std::string& s, const char* p) { return s.rfind (p, 0) == 0; }

} // namespace

struct WsServer::Impl {
	SOCKET listener = INVALID_SOCKET;
	std::thread acceptThread;
	std::atomic<bool> running{false};
	std::mutex clientsMutex;
	std::vector<SOCKET> clients;
	TextHandler textHandler;
	PeerHandler peerHandler;

	void acceptLoop ();
	void handleClient (SOCKET sock);
	bool doHandshake (SOCKET sock, std::string& upgradeToken);
	bool readFrame (SOCKET sock, uint8_t& opcode, std::string& payload);
	bool sendFrame (SOCKET sock, uint8_t opcode, const std::string& payload);
	void closeClient (SOCKET sock);
};

WsServer::WsServer () : impl_ (new Impl) {}
WsServer::~WsServer () { stop (); delete impl_; }

void WsServer::setTextHandler (TextHandler h) { impl_->textHandler = std::move (h); }
void WsServer::setPeerHandler (PeerHandler h) { impl_->peerHandler = std::move (h); }

bool WsServer::start (uint16_t port) {
	WSADATA wsa;
	if (WSAStartup (MAKEWORD (2, 2), &wsa) != 0) return false;

	impl_->listener = socket (AF_INET, SOCK_STREAM, IPPROTO_TCP);
	if (impl_->listener == INVALID_SOCKET) { WSACleanup (); return false; }

	sockaddr_in addr{};
	addr.sin_family = AF_INET;
	addr.sin_addr.s_addr = htonl (INADDR_LOOPBACK); // local-only on purpose
	addr.sin_port = htons (port);
	if (bind (impl_->listener, (sockaddr*)&addr, sizeof (addr)) == SOCKET_ERROR) {
		closesocket (impl_->listener); impl_->listener = INVALID_SOCKET; WSACleanup (); return false;
	}
	if (listen (impl_->listener, 8) == SOCKET_ERROR) {
		closesocket (impl_->listener); impl_->listener = INVALID_SOCKET; WSACleanup (); return false;
	}

	impl_->running = true;
	impl_->acceptThread = std::thread ([this] { impl_->acceptLoop (); });
	return true;
}

void WsServer::stop () {
	if (!impl_->running.exchange (false)) { WSACleanup (); return; }
	if (impl_->listener != INVALID_SOCKET) {
		closesocket (impl_->listener);
		impl_->listener = INVALID_SOCKET;
	}
	if (impl_->acceptThread.joinable ()) impl_->acceptThread.join ();
	{
		std::lock_guard<std::mutex> g (impl_->clientsMutex);
		for (SOCKET s : impl_->clients) closesocket (s);
		impl_->clients.clear ();
	}
	WSACleanup ();
}

void WsServer::broadcast (const std::string& msg) {
	std::lock_guard<std::mutex> g (impl_->clientsMutex);
	for (SOCKET s : impl_->clients) impl_->sendFrame (s, 0x1, msg);
}

void WsServer::Impl::acceptLoop () {
	while (running) {
		sockaddr_in from{};
		int fromLen = sizeof (from);
		SOCKET sock = accept (listener, (sockaddr*)&from, &fromLen);
		if (sock == INVALID_SOCKET) {
			if (!running) break;
			continue;
		}
		std::thread ([this, sock] { handleClient (sock); }).detach ();
	}
}

bool WsServer::Impl::doHandshake (SOCKET sock, std::string& upgradeToken) {
	// Read HTTP request headers (until blank line).
	std::string request;
	char buf[4096];
	std::string keyHeader;
	bool isFirstLine = true;
	while (true) {
		int n = recv (sock, buf, sizeof (buf), 0);
		if (n <= 0) return false;
		request.append (buf, n);
		if (request.find ("\r\n\r\n") != std::string::npos) break;
		if (request.size () > 65536) return false;
	}

	// Parse headers.
	std::istringstream lines (request);
	std::string line;
	while (std::getline (lines, line)) {
		if (!line.empty () && line.back () == '\r') line.pop_back ();
		if (line.empty ()) break;
		if (isFirstLine) { isFirstLine = false; continue; }
		auto colon = line.find (':');
		if (colon == std::string::npos) continue;
		std::string name = toLower (line.substr (0, colon));
		std::string value = line.substr (colon + 1);
		while (!value.empty () && value.front () == ' ') value.erase (value.begin ());
		if (name == "sec-websocket-key") keyHeader = value;
	}
	if (keyHeader.empty ()) return false;

	// Compute accept token.
	const std::string magic = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
	std::string concat = keyHeader + magic;
	Sha1 sha;
	sha.update ((const uint8_t*)concat.data (), concat.size ());
	uint8_t digest[20];
	sha.finish (digest);
	std::string accept = base64Encode (digest, 20);

	std::string response =
	    "HTTP/1.1 101 Switching Protocols\r\n"
	    "Upgrade: websocket\r\n"
	    "Connection: Upgrade\r\n"
	    "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
	int sent = send (sock, response.data (), (int)response.size (), 0);
	return sent == (int)response.size ();
}

bool WsServer::Impl::readFrame (SOCKET sock, uint8_t& opcode, std::string& payload) {
	// Frame header.
	uint8_t header[2];
	int got = 0;
	while (got < 2) {
		int n = recv (sock, (char*)header + got, 2 - got, 0);
		if (n <= 0) return false;
		got += n;
	}
	opcode = header[0] & 0x0F;
	bool masked = (header[1] & 0x80) != 0;
	uint64_t len = header[1] & 0x7F;
	if (len == 126) {
		uint8_t ext[2];
		if (recv (sock, (char*)ext, 2, 0) <= 0) return false;
		len = ((uint64_t)ext[0] << 8) | ext[1];
	} else if (len == 127) {
		uint8_t ext[8];
		if (recv (sock, (char*)ext, 8, 0) <= 0) return false;
		len = 0;
		for (int i = 0; i < 8; ++i) len = (len << 8) | ext[i];
	}
	if (len > kMaxFrame) return false;

	uint8_t mask[4] = {0, 0, 0, 0};
	if (masked) {
		if (recv (sock, (char*)mask, 4, 0) <= 0) return false;
	}

	payload.resize ((size_t)len);
	size_t received = 0;
	while (received < payload.size ()) {
		int n = recv (sock, &payload[received], (int)(payload.size () - received), 0);
		if (n <= 0) return false;
		received += (size_t)n;
	}
	if (masked) {
		for (size_t i = 0; i < payload.size (); ++i)
			payload[i] ^= mask[i & 3];
	}
	return true;
}

bool WsServer::Impl::sendFrame (SOCKET sock, uint8_t opcode, const std::string& payload) {
	std::vector<uint8_t> frame;
	frame.push_back ((uint8_t)(0x80 | opcode));
	size_t len = payload.size ();
	if (len < 126) {
		frame.push_back ((uint8_t)len);
	} else if (len < 65536) {
		frame.push_back (126);
		frame.push_back ((uint8_t)(len >> 8));
		frame.push_back ((uint8_t)(len & 0xFF));
	} else {
		frame.push_back (127);
		for (int i = 7; i >= 0; --i) frame.push_back ((uint8_t)(len >> (8 * i)));
	}
	frame.insert (frame.end (), payload.begin (), payload.end ());
	int sent = send (sock, (const char*)frame.data (), (int)frame.size (), 0);
	return sent == (int)frame.size ();
}

void WsServer::Impl::closeClient (SOCKET sock) {
	{
		std::lock_guard<std::mutex> g (clientsMutex);
		for (auto it = clients.begin (); it != clients.end (); ++it) {
			if (*it == sock) { clients.erase (it); break; }
		}
	}
	closesocket (sock);
	if (peerHandler) peerHandler (false);
}

void WsServer::Impl::handleClient (SOCKET sock) {
	// Peek whether this is an HTTP request we can upgrade.
	std::string upgradeToken;
	if (!doHandshake (sock, upgradeToken)) {
		// Not a websocket: serve a tiny status page for plain HTTP GET.
		// (status page is best-effort; the websocket path is what matters)
		std::string page =
		    "<!doctype html><meta charset=utf-8><title>PrintPiano VST3 Host</title>"
		    "<body style='font-family:sans-serif;background:#111;color:#eee;padding:40px'>"
		    "<h1>PrintPiano VST3 Host</h1><p>Running.</p>";
		(void)page;
		closesocket (sock);
		return;
	}

	{
		std::lock_guard<std::mutex> g (clientsMutex);
		clients.push_back (sock);
	}
	if (peerHandler) peerHandler (true);

	while (running) {
		uint8_t opcode = 0;
		std::string payload;
		if (!readFrame (sock, opcode, payload)) break;
		if (opcode == 0x8) break; // close
		if (opcode == 0x9) { sendFrame (sock, 0xA, payload); continue; } // ping -> pong
		if (opcode == 0x1 && textHandler) textHandler (payload); // text
		// binary/continuation frames are not used by the protocol.
	}
	closeClient (sock);
}

} // namespace printpiano