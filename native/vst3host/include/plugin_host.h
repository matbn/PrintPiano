//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : include/plugin_host.h
// Description : Loads, scans and runs VST3 plug-ins (instruments and effects)
//               using the Steinberg VST3 SDK hosting layer. Owns the audio
//               processing thread, the MIDI event routing and the native
//               editor windows.
//
// License     : Apache License 2.0 (see ../../../LICENSE).
//-----------------------------------------------------------------------------

#pragma once

#include <atomic>
#include <cstdint>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

// Forward declarations keep this header light; the SDK headers are only needed
// in the implementation file.
namespace Steinberg { namespace Vst { class IComponent; class IEditController; } }

namespace printpiano {

/// One discovered VST3 class (a single component inside a .vst3 bundle).
struct PluginInfo {
	int id = 0;              ///< host-assigned instance id (unique per loaded class)
	std::string name;        ///< plug-in name
	std::string vendor;      ///< vendor name
	std::string category;    ///< e.g. "Component"
	std::string path;        ///< absolute path to the .vst3 file
	bool hasEditor = false;  ///< provides a native editor view
	bool isInstrument = false; ///< has a MIDI instrument bus
};

/// A loaded plug-in instance ready to process audio.
struct PluginInstance {
	int id = 0;
	PluginInfo info;
	// SDK objects (owned, kept here so the header stays lightweight).
	void* component = nullptr;     ///< Steinberg::Vst::IComponent*
	void* controller = nullptr;    ///< Steinberg::Vst::IEditController*
	/// Steinberg::Vst::PlugProvider*. Must stay alive for the instance's
	/// lifetime: its destructor calls IPluginBase::terminate(), which removes
	/// all busses and disconnects the controller.
	void* provider = nullptr;
	/// VST3::Hosting::Module::Ptr (std::shared_ptr<Module>) stored type-erased.
	/// Keeping the shared_ptr alive keeps the plug-in's DLL loaded. Cast back
	/// to std::shared_ptr<VST3::Hosting::Module> in the .cpp via reinterpret.
	std::shared_ptr<void> module;
	// Audio state.
	std::atomic<bool> active{false};
	double sampleRate = 44100.0;
	int blockSize = 512;
	int numInputChannels = 0;   ///< MIDI event bus capacity (instruments) or audio ins
	int numOutputChannels = 2;
	std::vector<float> inputBuffer;   ///< interleaved audio input (effects)
	std::vector<float> outputBuffer;  ///< interleaved audio output
	// Parameters (cached for reporting).
	struct Param { int index; std::string title; float value; };
	std::vector<Param> params;
	// Editor window (native).
	void* editorView = nullptr;  ///< Steinberg::IPlugView*
	void* editorHwnd = nullptr;  ///< HWND of the top-level editor window
	bool editorOpen = false;
	// Per-instance audio processing state (VST3::HostProcessData*). Created on
	// load, prepared on first process() call, destroyed on close. Owned here so
	// each instance keeps its own bus buffers (the SDK HostProcessData is NOT
	// safe to share between instances or threads).
	void* hostProcessData = nullptr;
	// Per-instance MIDI event queue (SDK EventList). Drained in process().
	void* eventList = nullptr;
	// Per-instance parameter changes (SDK ParameterChanges). Filled in process().
	void* paramChanges = nullptr;
};

/// Callbacks the host uses to talk back to the WebSocket layer.
struct HostCallbacks {
	/// Send a raw JSON string to all clients.
	void (*sendJson)(const std::string& json);
	/// Called when a plug-in's parameter changes (from the audio thread).
	void (*onParamChange)(int instanceId, int paramIndex, float value);
};

/// The central VST3 host.
class VstHost {
public:
	VstHost ();
	~VstHost ();

	/// Set the callbacks used to push events to connected clients.
	void setCallbacks (HostCallbacks cb) { callbacks_ = cb; }

	/// Scan the given .vst3 file (or directory) and push a "scan" message.
	void scan (const std::string& path);

	/// Load the plug-in class @classId from @path. Returns the instance id,
	/// or -1 on failure (and pushes an "error" message).
	int load (const std::string& path, int classId);

	/// Close the instance @id.
	void close (int id);

	/// Send a MIDI note event to instance @id. gate=true -> note on.
	void note (int id, int channel, int note, float velocity, bool gate);

	/// Set a parameter (normalized 0..1) on instance @id.
	void setParam (int id, int paramIndex, float value);

	/// Set the sample rate used for plug-in setupProcessing() (from the audio
	/// device mix format). Call before load(); default is 44100 Hz.
	void setSampleRate (double sampleRate);

	/// Open or close the native editor window for instance @id.
	void setEditor (int id, bool open);

	/// Process @numSamples of audio for instance @id into @out (interleaved).
	/// Returns the number of channels written, or 0 on failure.
	int process (int id, const float* in, float* out, int numSamples, int numChannels);

	/// Processes every loaded instance in a single call (called from the audio
	/// render thread). Input @in and @mix (both interleaved float buffers of
	/// numSamples * numChannels) must not alias; @mix is accumulated into.
	/// Returns how many instances were processed.
	int processAll (const float* in, float* mix, int numSamples, int numChannels);

	/// Tear down everything (called on shutdown).
	void shutdown ();

private:
	struct Impl;
	std::unique_ptr<Impl> impl_;
	HostCallbacks callbacks_{};
};

} // namespace printpiano