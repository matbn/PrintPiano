//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : src/main.cpp
// Description : Entry point. Starts the WebSocket server, wires it to the
//               VST3 host, and runs a simple real-time audio callback that
//               pumps MIDI into loaded plug-ins and renders their output to a
//               WASAPI shared-mode output device (so users can hear instruments
//               and effects while the browser app drives them).
//
// License     : Apache License 2.0 (see ../../../LICENSE).
//-----------------------------------------------------------------------------

#include "plugin_host.h"
#include "protocol.h"
#include "ws_server.h"

#include <windows.h>

#include <audioclient.h>
#include <mmdeviceapi.h>
#include <mmreg.h>
#include <shlobj.h>
#include <functiondiscoverykeys_devpkey.h>

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#pragma comment (lib, "ole32.lib")
#pragma comment (lib, "winmm.lib")

// Link the VST3 SDK base + hosting libraries (provided by the build script).
// These are resolved by build_host.bat via the SDK's compiled libs.

namespace printpiano {

namespace {

// ---------------------------------------------------------------------------
// Tiny JSON field extractor (flat objects only, which is all we parse).
// ---------------------------------------------------------------------------
bool jsonGetInt (const std::string& s, const std::string& key, int& out) {
	std::string pat = "\"" + key + "\":";
	size_t p = s.find (pat);
	if (p == std::string::npos) return false;
	p += pat.size ();
	while (p < s.size () && (s[p] == ' ' || s[p] == '\t')) ++p;
	char* end = nullptr;
	long v = strtol (s.c_str () + p, &end, 10);
	if (end == s.c_str () + p) return false;
	out = (int)v;
	return true;
}

bool jsonGetStr (const std::string& s, const std::string& key, std::string& out) {
	std::string pat = "\"" + key + "\":" ;
	size_t p = s.find (pat);
	if (p == std::string::npos) return false;
	p += pat.size ();
	while (p < s.size () && (s[p] == ' ' || s[p] == '	')) ++p;
	if (p >= s.size () || s[p] != '"') return false;
	++p;
	size_t end = s.find ('"', p);
	if (end == std::string::npos) return false;
	out = s.substr (p, end - p);
	return true;
}

bool jsonGetDouble (const std::string& s, const std::string& key, double& out) {
	std::string pat = "\"" + key + "\":";
	size_t p = s.find (pat);
	if (p == std::string::npos) return false;
	p += pat.size ();
	char* end = nullptr;
	double v = strtod (s.c_str () + p, &end);
	if (end == s.c_str () + p) return false;
	out = v;
	return true;
}

bool jsonGetBool (const std::string& s, const std::string& key, bool& out) {
	std::string pat = "\"" + key + "\":";
	size_t p = s.find (pat);
	if (p == std::string::npos) return false;
	if (s.compare (p + pat.size (), 4, "true") == 0) { out = true; return true; }
	if (s.compare (p + pat.size (), 5, "false") == 0) { out = false; return true; }
	return false;
}

// ---------------------------------------------------------------------------
// WASAPI shared-mode output device.
// ---------------------------------------------------------------------------
class AudioOutput {
public:
	~AudioOutput () { stop (); }

	/// Open the default render device. Returns false if unavailable.
	bool start (VstHost* host, int blockSize = 512) {
		host_ = host;
		blockSize_ = blockSize;

		if (FAILED (CoInitializeEx (nullptr, COINIT_APARTMENTTHREADED))) {
			// Another thread may have initialised COM; that's fine.
		}

		IMMDeviceEnumerator* enumerator = nullptr;
		if (FAILED (CoCreateInstance (__uuidof (MMDeviceEnumerator), nullptr,
		                CLSCTX_ALL, __uuidof (IMMDeviceEnumerator), (void**)&enumerator)))
			return false;

		IMMDevice* device = nullptr;
		if (FAILED (enumerator->GetDefaultAudioEndpoint (eRender, eMultimedia, &device))) {
			enumerator->Release ();
			return false;
		}
		enumerator->Release ();

		if (FAILED (device->Activate (__uuidof (IAudioClient), CLSCTX_ALL, nullptr,
		                (void**)&client_))) {
			device->Release ();
			return false;
		}
		device->Release ();

		// Shared event-driven render device. We render 32-bit float into the
		// device's mix format. The mix format is captured so the render loop can
		// verify it really is IEEE float (the common case on modern Windows); if
		// it is not, audio output is skipped rather than corrupting the buffer.
		WAVEFORMATEX* mixFormat = nullptr;
		if (FAILED (client_->GetMixFormat (&mixFormat))) return false;
		// The mix format is usually WAVE_FORMAT_EXTENSIBLE wrapping IEEE float.
		// Detect 32-bit float stereo either way so the render loop writes correctly.
		mixIsFloat32 = false;
		if (mixFormat->wFormatTag == WAVE_FORMAT_IEEE_FLOAT &&
		    mixFormat->wBitsPerSample == 32 && mixFormat->nChannels == 2) {
			mixIsFloat32 = true;
		} else if (mixFormat->wFormatTag == WAVE_FORMAT_EXTENSIBLE &&
		           mixFormat->wBitsPerSample == 32 && mixFormat->nChannels == 2) {
			// SubFormat GUID follows WAVEFORMATEX + wValidBitsPerSample + dwChannelMask.
			// For IEEE float, SubFormat.Data1 == 0x00000003 (KSDATAFORMAT_SUBTYPE_IEEE_FLOAT).
			auto* ext = reinterpret_cast<WAVEFORMATEXTENSIBLE*> (mixFormat);
			mixIsFloat32 = (ext->SubFormat.Data1 == 0x00000003);
		}
		// Plug-ins must be configured at the device's actual sample rate,
		// otherwise instruments render at the wrong pitch.
		if (host_) host_->setSampleRate ((double)mixFormat->nSamplesPerSec);

		fprintf (stdout, "PrintPiano VST3 Host mix format: tag=%u bits=%u ch=%u float32=%d\n",
		         (unsigned)mixFormat->wFormatTag, (unsigned)mixFormat->wBitsPerSample,
		         (unsigned)mixFormat->nChannels, (int)mixIsFloat32);

		// Buffer duration: 3x block size, converted to 100-nanosecond units
		// (3 * blockSize frames / sampleRate seconds).
		LONGLONG bufferDuration = (LONGLONG)blockSize_ * 3 * 10000000LL
		                          / (LONGLONG)mixFormat->nSamplesPerSec;
		if (bufferDuration < 100000) bufferDuration = 100000;
		if (FAILED (client_->Initialize (AUDCLNT_SHAREMODE_SHARED,
		                AUDCLNT_STREAMFLAGS_EVENTCALLBACK,
		                bufferDuration, 0, mixFormat, nullptr))) {
			CoTaskMemFree (mixFormat);
			return false;
		}
		CoTaskMemFree (mixFormat);

		event_ = CreateEvent (nullptr, FALSE, FALSE, nullptr);
		if (!event_) return false;
		client_->SetEventHandle (event_);

		if (FAILED (client_->GetService (__uuidof (IAudioRenderClient),
		                (void**)&render_)))
			return false;

		running_ = true;
		thread_ = std::thread ([this] { renderLoop (); });
		client_->Start ();
		return true;
	}

	void stop () {
		if (!running_) return;
		running_ = false;
		if (client_) client_->Stop ();
		if (thread_.joinable ()) thread_.join ();
		if (event_) CloseHandle (event_);
		event_ = nullptr;
		if (render_) render_->Release ();
		if (client_) client_->Release ();
		client_ = nullptr;
		render_ = nullptr;
	}

private:
	void renderLoop () {
		std::vector<float> buffer ((size_t)blockSize_ * 2, 0.f);
		while (running_) {
			// Event-driven loop: the audio engine signals event_ when a period
			// has been consumed and the endpoint buffer has space to fill.
			DWORD wait = WaitForSingleObject (event_, 100);
			if (wait != WAIT_OBJECT_0) continue;

			UINT32 pad = 0;
			if (FAILED (client_->GetCurrentPadding (&pad))) continue;
			UINT32 available = 0;
			if (FAILED (client_->GetBufferSize (&available))) continue;
			if (available <= pad) continue;
			UINT32 framesToFill = available - pad;
			if (framesToFill > (UINT32)blockSize_) framesToFill = blockSize_;

			std::fill (buffer.begin (), buffer.end (), 0.f);

			// Process every loaded instance (instruments and/or effects) and
			// accumulate the result into the mix buffer. Input is zero: the
			// browser app has no audio input source yet, so effects hear
			// silence and instruments are driven purely by MIDI events.
			if (host_)
				host_->processAll (nullptr, buffer.data (), (int)framesToFill, 2);

			BYTE* data = nullptr;
			if (FAILED (render_->GetBuffer (framesToFill, &data))) continue;

			// Copy the mix into the WASAPI buffer. The render loop only writes
			// when the device mix format is 32-bit float stereo (verified at
			// start); otherwise it advances the buffer silently.
			if (mixIsFloat32) {
				float* dest = reinterpret_cast<float*> (data);
				size_t copyFrames = (size_t)framesToFill * 2;
				for (size_t i = 0; i < copyFrames; ++i) {
					float v = buffer[i];
					dest[i] = (v > 1.f) ? 1.f : ((v < -1.f) ? -1.f : v); // soft clip
				}
			}

			if (FAILED (render_->ReleaseBuffer (framesToFill, 0))) break;
		}
	}

	VstHost* host_ = nullptr;
	IAudioClient* client_ = nullptr;
	IAudioRenderClient* render_ = nullptr;
	HANDLE event_ = nullptr;
	std::thread thread_;
	std::atomic<bool> running_{false};
	int blockSize_ = 512;
	bool mixIsFloat32 = false;
};

// ---------------------------------------------------------------------------
// Global host + audio output (single instance per process).
// ---------------------------------------------------------------------------
VstHost gHost;
AudioOutput gAudio;
WsServer gWs;
std::atomic<bool> gRunning{true};

void sendJsonToClients (const std::string& json) { gWs.broadcast (json); }

// ---------------------------------------------------------------------------
// Main-thread dispatch for editor window commands.
//
// WebSocket messages arrive on per-client worker threads. Win32 window
// ownership and the message pump live on the main thread, so editor open /
// close requests are posted to a message-only window owned by the main
// thread. Creating the editor HWND on a worker thread would leave it without
// a message pump, and the window would die as soon as the browser disconnected.
// ---------------------------------------------------------------------------
HWND gDispatchHwnd = nullptr;

LRESULT CALLBACK dispatchWndProc (HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
	if (msg == WM_APP + 1) {
		gHost.setEditor ((int)wParam, lParam != 0);
		return 0;
	}
	if (msg == WM_APP + 2) {
		gHost.close ((int)wParam);
		return 0;
	}
	return DefWindowProcW (hwnd, msg, wParam, lParam);
}

void ensureDispatchWindow () {
	WNDCLASSW wc{};
	wc.lpfnWndProc = dispatchWndProc;
	wc.hInstance = GetModuleHandleW (nullptr);
	wc.lpszClassName = L"PrintPianoHostDispatch";
	RegisterClassW (&wc);
	gDispatchHwnd = CreateWindowExW (0, L"PrintPianoHostDispatch", L"", 0,
	    0, 0, 0, 0, HWND_MESSAGE, nullptr, GetModuleHandleW (nullptr), nullptr);
}

void postEditorCommand (int id, bool open) {
	if (gDispatchHwnd)
		PostMessageW (gDispatchHwnd, WM_APP + 1, (WPARAM)id, open ? 1 : 0);
}

void postCloseCommand (int id) {
	if (gDispatchHwnd)
		PostMessageW (gDispatchHwnd, WM_APP + 2, (WPARAM)id, 0);
}

// WebSocket messages arrive on per-client worker threads. Loading or scanning a
// plug-in calls VST3::Hosting::Module::create(), which runs the module's InitDll
// -> VSTGUI::init() -> Win32Factory (Direct2D, DirectWrite and WIC factories are
// created with CoCreateInstance). COM must therefore be initialised on this
// thread before the module is loaded, otherwise the WIC imaging factory stays
// null and the first VSTGUI bitmap load crashes the host.
void ensureThreadCom () {
	thread_local bool initialized = false;
	if (!initialized) {
		CoInitializeEx (nullptr, COINIT_MULTITHREADED);
		initialized = true;
	}
}

void onClientMessage (const std::string& msg) {
	ensureThreadCom ();
	std::string type;
	if (!jsonGetStr (msg, "type", type)) return;

	if (type == "hello") {
		std::ostringstream j;
		j << "{\"type\":\"hello\",\"host\":\"" << kHostName
		  << "\",\"version\":\"" << kProtocolVersion << "\"}";
		gWs.broadcast (j.str ());
	} else if (type == "scan") {
		std::string path;
		// Default scan location: the common VST3 folder on Windows.
		// VST3 plugins are typically installed to:
		//   C:\Program Files\Common Files\VST3  (64-bit)
		//   C:\Program Files (x86)\Common Files\VST3  (32-bit, rare)
		// We scan the 64-bit common folder first, then fall back to the
		// per-user VST3 folder.
		wchar_t commonFiles[MAX_PATH];
		if (FAILED (SHGetFolderPathW (nullptr, CSIDL_PROGRAM_FILES_COMMON, nullptr, 0, commonFiles)))
			wcscpy (commonFiles, L"C:\\Program Files\\Common Files");
		std::wstring defaultDir = commonFiles;
		defaultDir += L"\\VST3";
		// Convert to UTF-8 for the host.
		char utf8[MAX_PATH * 4];
		int n = WideCharToMultiByte (CP_UTF8, 0, defaultDir.c_str (), -1,
		            utf8, sizeof (utf8), nullptr, nullptr);
		std::string dir = (n > 0) ? std::string (utf8, n - 1) : std::string (".");
		// Only override the default scan directory when a non-empty path is given.
		if (jsonGetStr (msg, "path", path) && !path.empty ()) dir = path;
		gHost.scan (dir);
	} else if (type == "load") {
		std::string path;
		int id = -1;
		jsonGetStr (msg, "path", path);
		jsonGetInt (msg, "id", id);
		if (path.empty ()) {
			gWs.broadcast ("{\"type\":\"error\",\"id\":null,\"message\":\"missing path\"}");
			return;
		}
		gHost.load (path, id);
	} else if (type == "close") {
		int id = -1;
		if (jsonGetInt (msg, "id", id)) postCloseCommand (id);
	} else if (type == "note") {
		int id = -1, channel = 0, note = 0;
		double velocity = 0.8;
		bool gate = true;
		jsonGetInt (msg, "id", id);
		jsonGetInt (msg, "channel", channel);
		jsonGetInt (msg, "note", note);
		jsonGetDouble (msg, "velocity", velocity);
		jsonGetBool (msg, "gate", gate);
		if (id >= 0) gHost.note (id, channel, note, (float)velocity, gate);
	} else if (type == "param") {
		int id = -1, index = -1;
		double value = 0;
		jsonGetInt (msg, "id", id);
		jsonGetInt (msg, "index", index);
		jsonGetDouble (msg, "value", value);
		if (id >= 0 && index >= 0) gHost.setParam (id, index, (float)value);
	} else if (type == "editor") {
		int id = -1;
		std::string action;
		jsonGetInt (msg, "id", id);
		jsonGetStr (msg, "action", action);
		if (id >= 0) postEditorCommand (id, action == "open");
	}
}

} // namespace

} // namespace printpiano

int main (int argc, char** argv) {
	using namespace printpiano;

	// Unbuffered stdout so diagnostic lines appear immediately when the host
	// is launched with output redirected to a log file.
	setvbuf (stdout, nullptr, _IONBF, 0);

	uint16_t port = 8765;
	if (argc > 1) port = (uint16_t)atoi (argv[1]);

	gHost.setCallbacks ({ &sendJsonToClients, nullptr });
	gWs.setTextHandler (&onClientMessage);
	ensureDispatchWindow ();

	if (!gWs.start (port)) {
		fprintf (stderr, "Failed to start WebSocket server on port %u\n", port);
		return 1;
	}
	fprintf (stdout, "PrintPiano VST3 Host listening on ws://127.0.0.1:%u\n", port);

	// Start audio output (best effort; head-less validation still works).
	gAudio.start (&gHost);

	// Run the Win32 message pump until Ctrl-C / window close.
	// The editor windows need a message loop to paint and receive input.
	MSG msg;
	while (gRunning) {
		if (PeekMessage (&msg, nullptr, 0, 0, PM_REMOVE)) {
			if (msg.message == WM_QUIT) break;
			TranslateMessage (&msg);
			DispatchMessage (&msg);
		} else {
			std::this_thread::sleep_for (std::chrono::milliseconds (10));
		}
	}

	gAudio.stop ();
	gWs.stop ();
	gHost.shutdown ();
	return 0;
}