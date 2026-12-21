//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : include/ws_server.h
// Description : Minimal WebSocket + HTTP server built directly on WinSock2.
//               No third-party dependencies (keeps the project license-clean:
//               MIT-only). Supports one or more concurrent browser clients.
//
// License     : MIT (see ../LICENSE).
//-----------------------------------------------------------------------------

#pragma once

#include <cstdint>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace printpiano {

/// Callback invoked with a decoded text message from a client.
using TextHandler = std::function<void(const std::string& msg)>;
/// Callback invoked when a client connects or disconnects.
using PeerHandler = std::function<void(bool connected)>;

/// A tiny single-purpose WebSocket server.
///
/// It serves two things on the same port:
///  - HTTP GET on the root path returns a small status page (so a human can
///    verify the host is up from a browser).
///  - WebSocket upgrade (RFC 6455) for the JSON control protocol.
///
/// Text frames only (no fragmentation, no permessage-deflate), which is all
/// the control protocol needs. Ping frames are answered with Pong.
class WsServer {
public:
	WsServer ();
	~WsServer ();

	/// Start listening on @port. Returns false on failure.
	bool start (uint16_t port);
	/// Stop the server and close all clients.
	void stop ();

	/// Set the handler for inbound text messages.
	void setTextHandler (TextHandler h);
	/// Set the handler for peer connect/disconnect events.
	void setPeerHandler (PeerHandler h);

	/// Send a text message to every connected client.
	void broadcast (const std::string& msg);

private:
	struct Impl;
	Impl* impl_;
};

} // namespace printpiano