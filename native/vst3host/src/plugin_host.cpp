//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : src/plugin_host.cpp
// Description : VST3 plug-in loading, scanning, audio processing, MIDI routing
//               and native editor windows, built on the Steinberg VST3 SDK
//               hosting layer (public.sdk/source/vst/hosting).
//
// License     : Apache License 2.0 (see ../../../LICENSE).
//-----------------------------------------------------------------------------

#include "plugin_host.h"
#include "protocol.h"

#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/plugprovider.h"
#include "public.sdk/source/vst/hosting/processdata.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"

#include "pluginterfaces/base/funknown.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/vstspeaker.h"
#include "pluginterfaces/vst/vsttypes.h"

#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <deque>
#include <filesystem>
#include <map>
#include <sstream>

namespace printpiano {

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace {

// VST3 audio effect category. Defined in the SDK as kVstAudioEffectClass
// in public.sdk/source/vst/vstaudioeffect.h (and ivstaudioprocessor.h).
// We also accept instrument category ("Instrument Module Class").
constexpr const char* kAudioEffectClass = "Audio Module Class";
constexpr const char* kInstrumentClass = "Instrument Module Class";

/// Per-window data stored in GWLP_USERDATA so the editor window's WndProc can
/// route the user's close-button request back through VstHost::setEditor().
struct EditorWindowData {
	VstHost* host;
	int id;
};

LRESULT CALLBACK editorWndProc (HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
	if (msg == WM_CLOSE) {
		auto* data = (EditorWindowData*)GetWindowLongPtrW (hwnd, GWLP_USERDATA);
		if (data && data->host && data->id > 0) {
			// Detach the plug-in view and destroy the window via the normal
			// editor-close path (runs on this same UI thread).
			data->host->setEditor (data->id, false);
			return 0;
		}
		DestroyWindow (hwnd);
		return 0;
	}
	if (msg == WM_NCDESTROY) {
		auto* data = (EditorWindowData*)GetWindowLongPtrW (hwnd, GWLP_USERDATA);
		SetWindowLongPtrW (hwnd, GWLP_USERDATA, 0);
		delete data;
	}
	return DefWindowProcW (hwnd, msg, wParam, lParam);
}

/// Registers the host's top-level editor window class (once). Returns the class
/// atom, or 0 on failure. A dedicated class (not the system "EDIT") is required
/// so the plug-in's child view receives the full window surface.
ATOM ensureEditorClass () {
	static ATOM atom = 0;
	if (atom) return atom;
	WNDCLASSEXW wc{};
	wc.cbSize = sizeof (wc);
	wc.style = CS_HREDRAW | CS_VREDRAW;
	wc.hInstance = GetModuleHandle (nullptr);
	wc.lpfnWndProc = editorWndProc;
	wc.hCursor = LoadCursor (nullptr, IDC_ARROW);
	wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
	wc.lpszClassName = L"PrintPianoVst3Editor";
	atom = RegisterClassExW (&wc);
	return atom;
}

std::string jsonEscape (const std::string& s) {
	std::string out;
	out.reserve (s.size () + 8);
	for (char c : s) {
		switch (c) {
			case '"': out += "\\\""; break;
			case '\\': out += "\\\\"; break;
			case '\n': out += "\\n"; break;
			case '\r': out += "\\r"; break;
			case '\t': out += "\\t"; break;
			default:
				if ((unsigned char)c < 0x20) {
					char buf[8];
					snprintf (buf, sizeof (buf), "\\u%04x", c);
					out += buf;
				} else {
					out += c;
				}
		}
	}
	return out;
}

std::string pluginInfoJson (const PluginInfo& info) {
	std::ostringstream j;
	j << "{\"id\":" << info.id
	  << ",\"name\":\"" << jsonEscape (info.name) << "\""
	  << ",\"vendor\":\"" << jsonEscape (info.vendor) << "\""
	  << ",\"category\":\"" << jsonEscape (info.category) << "\""
	  << ",\"path\":\"" << jsonEscape (info.path) << "\""
	  << ",\"hasEditor\":" << (info.hasEditor ? "true" : "false")
	  << ",\"isInstrument\":" << (info.isInstrument ? "true" : "false")
	  << "}";
	return j.str ();
}

/// Minimal IPlugFrame implementation: only supports resizing the host window.
class HostPlugFrame : public IPlugFrame {
public:
	HostPlugFrame (HWND hwnd) : hwnd_ (hwnd) {}
	tresult PLUGIN_API resizeView (IPlugView* /*view*/, ViewRect* newSize) override {
		if (newSize && hwnd_) {
			MoveWindow (hwnd_, 0, 0, newSize->getWidth (), newSize->getHeight (), TRUE);
		}
		return kResultTrue;
	}
	tresult PLUGIN_API queryInterface (const TUID _iid, void** obj) override {
		if (FUnknownPrivate::iidEqual (_iid, IPlugFrame::iid) ||
		    FUnknownPrivate::iidEqual (_iid, FUnknown::iid)) {
			*obj = this;
			addRef ();
			return kResultTrue;
		}
		return kNoInterface;
	}
	uint32 PLUGIN_API addRef () override { return ++refCount_; }
	uint32 PLUGIN_API release () override { return --refCount_; }
private:
	HWND hwnd_;
	volatile long refCount_ = 1;
};

} // namespace

struct VstHost::Impl {
	std::mutex mutex;
	std::map<int, std::shared_ptr<PluginInstance>> instances;
	int nextId = 1;

	// MIDI event routing: note() enqueues, process() drains per instance.
	std::mutex midiMutex;
	std::map<int, std::deque<Event>> midiQueues;

	Vst::HostApplication* hostApp = nullptr;
	double sampleRate = 44100.0;

	~Impl () {
		for (auto& [id, inst] : instances) {
			if (inst->editorView) {
				((IPlugView*)inst->editorView)->setFrame (nullptr);
				((IPlugView*)inst->editorView)->removed ();
				((IPlugView*)inst->editorView)->release ();
				inst->editorView = nullptr;
			}
			if (inst->editorHwnd) {
				DestroyWindow ((HWND)inst->editorHwnd);
				inst->editorHwnd = nullptr;
			}
			if (inst->controller) ((IEditController*)inst->controller)->release ();
			if (inst->component) ((IComponent*)inst->component)->release ();
			if (inst->provider) {
				delete (Vst::PlugProvider*)inst->provider;
				inst->provider = nullptr;
			}
			// inst->module is a std::shared_ptr<void> wrapping the Module::Ptr;
			// it releases the plug-in DLL automatically when reset. Do NOT call
			// module->release() — VST3::Hosting::Module has no manual ref-counting.
			inst->module.reset ();
		}
		if (hostApp) hostApp->release ();
	}
};

VstHost::VstHost () : impl_ (std::make_unique<Impl> ()) {
	impl_->hostApp = new Vst::HostApplication ();
	PluginContextFactory::instance ().setPluginContext (impl_->hostApp);
}

VstHost::~VstHost () { shutdown (); }

void VstHost::shutdown () {
	PluginContextFactory::instance ().setPluginContext (nullptr);
	impl_.reset ();
}

void VstHost::setSampleRate (double sampleRate) {
	if (sampleRate > 0.0) impl_->sampleRate = sampleRate;
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------
void VstHost::scan (const std::string& path) {
	std::vector<PluginInfo> found;
	std::error_code ec;

	auto scanFile = [&](const std::string& file) {
		std::string error;
		auto module = VST3::Hosting::Module::create (file, error);
		if (!module) return;
		auto factory = module->getFactory ();
		for (auto& classInfo : factory.classInfos ()) {
			// Accept only Audio Module Class and Instrument Module Class.
			// "Component Controller Class" is the controller side of the same
			// plugin and would create a duplicate entry.
			std::string cat = classInfo.category ();
			if (cat != kAudioEffectClass && cat != kInstrumentClass) continue;
			PluginInfo info;
			info.name = classInfo.name ();
			info.vendor = classInfo.vendor ();
			info.category = classInfo.category ();
			info.path = file;
			found.push_back (info);
		}
		// Module is a std::shared_ptr (VST3::Hosting::Module::Ptr); it releases
		// itself when this scope ends. Do NOT call module->release().
	};

	if (std::filesystem::is_directory (path, ec)) {
		for (auto& entry : std::filesystem::directory_iterator (path, ec)) {
			if (entry.path ().extension () == ".vst3")
				scanFile (entry.path ().string ());
		}
	} else if (std::filesystem::exists (path, ec)) {
		scanFile (path);
	}

	std::ostringstream j;
	j << "{\"type\":\"scan\",\"plugins\":[";
	for (size_t i = 0; i < found.size (); ++i) {
		found[i].id = (int)(i + 1);
		if (i) j << ",";
		j << pluginInfoJson (found[i]);
	}
	j << "]}";
	if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
int VstHost::load (const std::string& path, int /*classId*/) {
	std::string error;
	auto module = VST3::Hosting::Module::create (path, error);
	if (!module) {
		std::ostringstream j;
		j << "{\"type\":\"error\",\"id\":null,\"message\":\""
		  << jsonEscape ("Could not load module: " + error) << "\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return -1;
	}

	auto factory = module->getFactory ();
	factory.setHostContext (impl_->hostApp);

	IComponent* component = nullptr;
	IEditController* controller = nullptr;
	Vst::PlugProvider* provider = nullptr; // kept alive for the instance lifetime
	PluginInfo info;
	info.path = path;

	for (auto& classInfo : factory.classInfos ()) {
		std::string cat = classInfo.category ();
		if (cat != kAudioEffectClass && cat != kInstrumentClass) continue;
		// PlugProvider must be heap-allocated and stay alive while the instance
		// is in use: its destructor calls IPluginBase::terminate(), which removes
		// all busses and disconnects the controller. A stack-scoped provider
		// would tear the plug-in down as soon as this loop iteration ends.
		auto* candidate = new Vst::PlugProvider (factory, classInfo, true);
		if (!candidate->initialize ()) {
			delete candidate;
			continue;
		}
		component = candidate->getComponent ();
		controller = candidate->getController ();
		if (!component || !controller) {
			if (component) component->release ();
			if (controller) controller->release ();
			delete candidate;
			component = nullptr;
			controller = nullptr;
			continue;
		}
		provider = candidate;
		info.name = classInfo.name ();
		info.vendor = classInfo.vendor ();
		info.category = classInfo.category ();
		break;
	}

	if (!component || !controller) {
		// Module shared_ptr releases itself; no manual release.
		std::ostringstream j;
		j << "{\"type\":\"error\",\"id\":null,\"message\":\""
		  << jsonEscape ("No usable VST3 audio class found in " + path) << "\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return -1;
	}

	// We now own one reference each (getComponent/getController addRef).
	auto inst = std::make_shared<PluginInstance> ();
	inst->info = info;
	inst->component = component;
	inst->controller = controller;
	inst->provider = provider;
	// Keep the module DLL loaded for the lifetime of the instance: store the
	// shared_ptr (Module is ref-counted via std::shared_ptr, NOT a manual
	// addRef/release). The PlugProvider and the live plug-in objects refer
	// into the module, so the module must outlive the instance.
	inst->module = module;

	IComponent* comp = component;
	IEditController* ec = controller;

	// Instrument detection: does it have a main event (MIDI) input bus?
	// NOTE: IComponent::getBusCount takes (MediaType, BusDirection) only — the
	// BusType (kMain/kAux) is NOT a parameter here; it is reported per-bus by
	// getBusInfo. A simple instrument has one event-input bus.
	int eventInBuses = comp->getBusCount (Vst::kEvent, Vst::kInput);
	info.isInstrument = eventInBuses > 0;
	inst->info.isInstrument = info.isInstrument;

	int audioIn = comp->getBusCount (Vst::kAudio, Vst::kInput);
	int audioOut = comp->getBusCount (Vst::kAudio, Vst::kOutput);
	inst->numInputChannels = audioIn;
	inst->numOutputChannels = audioOut > 0 ? audioOut : 2;

	// NOTE: PlugProvider::initialize() already called IPluginBase::initialize
	// on both component and controller and connected them. Do NOT call
	// initialize() again — that would double-initialize the plug-in.

	// Configure real-time processing. IAudioProcessor is queried from the
	// component via the SDK's FUnknownPtr (a C-style cast to an interface
	// pointer is undefined behaviour because the vtable layout differs).
	FUnknownPtr<IAudioProcessor> processor = comp;
	if (processor) {
		ProcessSetup setup{};
		setup.sampleRate = impl_->sampleRate;
		setup.symbolicSampleSize = kSample32;
		setup.maxSamplesPerBlock = 512;
		setup.processMode = kRealtime;
		processor->setupProcessing (setup);
	}
	comp->setActive (true);

	inst->active = true;

	// Allocate per-instance processing helpers (SDK objects, stored as void* in
	// the lightweight header). These are owned by the instance and freed in
	// close().
	inst->hostProcessData = new Vst::HostProcessData ();
	inst->eventList = new Vst::EventList (64);
	inst->paramChanges = new Vst::ParameterChanges (64);

	int id;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		id = impl_->nextId++;
		impl_->instances[id] = inst;
	}

	std::ostringstream j;
	j << "{\"type\":\"loaded\",\"id\":" << id
	  << ",\"name\":\"" << jsonEscape (info.name) << "\""
	  << ",\"vendor\":\"" << jsonEscape (info.vendor) << "\""
	  << ",\"sampleRate\":" << impl_->sampleRate
	  << ",\"blockSize\":512"
	  << ",\"isInstrument\":" << (info.isInstrument ? "true" : "false")
	  << ",\"params\":[]}";
	if (callbacks_.sendJson) callbacks_.sendJson (j.str ());

	return id;
}

// ---------------------------------------------------------------------------
// Closing
// ---------------------------------------------------------------------------
void VstHost::close (int id) {
	std::shared_ptr<PluginInstance> inst;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		auto it = impl_->instances.find (id);
		if (it == impl_->instances.end ()) return;
		inst = it->second;
		impl_->instances.erase (it);
	}

	if (inst->editorView) {
		((IPlugView*)inst->editorView)->setFrame (nullptr);
		((IPlugView*)inst->editorView)->removed ();
		((IPlugView*)inst->editorView)->release ();
		inst->editorView = nullptr;
	}
	inst->editorOpen = false;
	if (inst->editorHwnd) {
		HWND hwnd = (HWND)inst->editorHwnd;
		inst->editorHwnd = nullptr;
		DestroyWindow (hwnd);
	}
	if (inst->hostProcessData) {
		((Vst::HostProcessData*)inst->hostProcessData)->unprepare ();
		delete (Vst::HostProcessData*)inst->hostProcessData;
		inst->hostProcessData = nullptr;
	}
	if (inst->eventList) {
		delete (Vst::EventList*)inst->eventList;
		inst->eventList = nullptr;
	}
	if (inst->paramChanges) {
		delete (Vst::ParameterChanges*)inst->paramChanges;
		inst->paramChanges = nullptr;
	}
	if (inst->component) {
		((IComponent*)inst->component)->setActive (false);
		((IComponent*)inst->component)->release ();
	}
	if (inst->controller) ((IEditController*)inst->controller)->release ();
	// Destroy the PlugProvider last: its destructor terminates the plug-in and
	// releases its own component/controller references.
	if (inst->provider) {
		delete (Vst::PlugProvider*)inst->provider;
		inst->provider = nullptr;
	}
	// inst->module is a std::shared_ptr (VST3::Hosting::Module::Ptr); it releases
	// the module automatically when the PluginInstance is destroyed. Do NOT call
	// module->release() (Module has no manual ref-counting).

	std::ostringstream j;
	j << "{\"type\":\"closed\",\"id\":" << id << "}";
	if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
}

// ---------------------------------------------------------------------------
// MIDI
// ---------------------------------------------------------------------------
void VstHost::note (int id, int channel, int note, float velocity, bool gate) {
	std::shared_ptr<PluginInstance> inst;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		auto it = impl_->instances.find (id);
		if (it == impl_->instances.end ()) return;
		inst = it->second;
	}

	Event ev{};
	if (gate) {
		ev.type = Event::kNoteOnEvent;
		ev.noteOn.channel = (int16_t)channel;
		ev.noteOn.pitch = (int16_t)note;
		ev.noteOn.velocity = velocity;
		ev.noteOn.tuning = 0.f;
		ev.noteOn.length = 0;
		ev.noteOn.noteId = -1;
	} else {
		ev.type = Event::kNoteOffEvent;
		ev.noteOff.channel = (int16_t)channel;
		ev.noteOff.pitch = (int16_t)note;
		ev.noteOff.velocity = velocity;
	}

	std::lock_guard<std::mutex> g (impl_->midiMutex);
	impl_->midiQueues[id].push_back (ev);
}

// ---------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------
void VstHost::setParam (int id, int paramIndex, float value) {
	std::shared_ptr<PluginInstance> inst;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		auto it = impl_->instances.find (id);
		if (it == impl_->instances.end ()) return;
		inst = it->second;
	}
	((IEditController*)inst->controller)->setParamNormalized ((ParamID)paramIndex, value);
}

// ---------------------------------------------------------------------------
// Editor (native window)
// ---------------------------------------------------------------------------
void VstHost::setEditor (int id, bool open) {
	std::shared_ptr<PluginInstance> inst;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		auto it = impl_->instances.find (id);
		if (it == impl_->instances.end ()) return;
		inst = it->second;
	}

	auto* ec = (IEditController*)inst->controller;

	if (!open) {
		if (inst->editorView) {
			auto* v = (IPlugView*)inst->editorView;
			v->setFrame (nullptr);
			v->removed ();
			v->release ();
			inst->editorView = nullptr;
		}
		inst->editorOpen = false;
		if (inst->editorHwnd) {
			HWND hwnd = (HWND)inst->editorHwnd;
			inst->editorHwnd = nullptr;
			DestroyWindow (hwnd);
		}
		std::ostringstream j;
		j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"closed\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	if (inst->editorOpen && inst->editorView) {
		std::ostringstream j;
		j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"open\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	IPlugView* view = ec->createView (ViewType::kEditor);
	if (!view) {
		std::ostringstream j;
		j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"unavailable\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	// Check the view can attach to a native HWND (Windows).
	if (view->isPlatformTypeSupported (kPlatformTypeHWND) != kResultTrue) {
		view->release ();
		std::ostringstream j;
		j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"unavailable\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	// Get the preferred editor size before attaching.
	ViewRect rect{};
	view->getSize (&rect);

	// Create a native top-level window to host the plug-in view.
	ensureEditorClass ();
	HWND hwnd = CreateWindowEx (
	    0, L"PrintPianoVst3Editor", L"PrintPiano VST3 Editor",
	    WS_OVERLAPPEDWINDOW | WS_VISIBLE,
	    CW_USEDEFAULT, CW_USEDEFAULT, 640, 480,
	    nullptr, nullptr, GetModuleHandle (nullptr), nullptr);
	if (!hwnd) {
		view->release ();
		std::ostringstream j;
		j << "{\"type\":\"error\",\"id\":" << id
		  << ",\"message\":\"Could not create editor window\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	// Remember which instance owns this window so WM_CLOSE (the user clicking
	// the X button) can route through setEditor() and detach the view cleanly.
	SetWindowLongPtrW (hwnd, GWLP_USERDATA, (LONG_PTR)new EditorWindowData { this, id });
	inst->editorHwnd = hwnd;

	// Provide a plug frame so the plug-in can request resizes. setFrame MUST be
	// called before attached() (the editorhost does this). The frame is an
	// IPlugFrame; we addRef it (setFrame addRefs internally) and release our
	// local reference right after.
	auto* frame = new HostPlugFrame (hwnd);
	view->setFrame (frame);
	frame->release (); // balance the addRef from the constructor

	// Attach the view to the native window.
	tresult res = view->attached (hwnd, kPlatformTypeHWND);
	if (res != kResultTrue) {
		view->setFrame (nullptr);
		view->removed ();
		view->release ();
		inst->editorHwnd = nullptr;
		DestroyWindow (hwnd);
		std::ostringstream j;
		j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"unavailable\"}";
		if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
		return;
	}

	// Resize the host window so the client area matches the editor size.
	if (rect.getWidth () > 0 && rect.getHeight () > 0) {
		RECT wr = { 0, 0, rect.getWidth (), rect.getHeight () };
		AdjustWindowRect (&wr, WS_OVERLAPPEDWINDOW, FALSE);
		MoveWindow (hwnd, 100, 100, wr.right - wr.left, wr.bottom - wr.top, TRUE);
		// Let the view know about its final size (VSTGUI editors depend on this).
		view->onSize (&rect);
	}

	inst->editorView = view;
	inst->editorOpen = true;

	std::ostringstream j;
	j << "{\"type\":\"editor\",\"id\":" << id << ",\"state\":\"open\"}";
	if (callbacks_.sendJson) callbacks_.sendJson (j.str ());
}

// ---------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------
int VstHost::process (int id, const float* in, float* out, int numSamples, int numChannels) {
	std::shared_ptr<PluginInstance> inst;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		auto it = impl_->instances.find (id);
		if (it == impl_->instances.end ()) return 0;
		inst = it->second;
	}

	IComponent* comp = (IComponent*)inst->component;
	// IAudioProcessor is queried from the component via FUnknownPtr — a C-style
	// cast to an interface pointer is undefined behaviour (different vtable).
	FUnknownPtr<IAudioProcessor> processor = comp;
	if (!processor) return 0;

	Vst::HostProcessData* hpData = (Vst::HostProcessData*)inst->hostProcessData;
	Vst::EventList* eventList = (Vst::EventList*)inst->eventList;
	Vst::ParameterChanges* paramChanges = (Vst::ParameterChanges*)inst->paramChanges;
	if (!hpData || !eventList || !paramChanges) return 0;

	// Prepare persistent bus buffers (once per block size). The HostProcessData
	// is per-instance (stored in PluginInstance), NOT a shared static.
	hpData->prepare (*comp, numSamples, kSample32);

	// Build the ProcessData from the prepared per-instance buffers.
	ProcessData& pd = *hpData;
	pd.processMode = kRealtime;
	pd.symbolicSampleSize = kSample32;
	pd.numSamples = numSamples;

	// Process context (tempo/state). The audiohost just zeroes it and sets tempo.
	ProcessContext processContext{};
	processContext.tempo = 120.0;
	pd.processContext = &processContext;

	// Parameter changes: this host does not currently route parameter automation
	// through the audio thread (setParam calls IEditController::setParamNormalized
	// directly on the UI thread). Provide an empty queue so the plug-in does not
	// dereference a null pointer.
	paramChanges->clearQueue ();
	pd.inputParameterChanges = paramChanges;
	pd.outputParameterChanges = nullptr;

	// Drain pending MIDI events into the per-instance EventList.
	eventList->clear ();
	{
		std::lock_guard<std::mutex> g (impl_->midiMutex);
		auto& q = impl_->midiQueues[id];
		while (!q.empty ()) {
			Event& e = q.front ();
			eventList->addEvent (e);
			q.pop_front ();
		}
	}
	pd.inputEvents = (eventList->getEventCount () > 0) ? eventList : nullptr;

	// Copy interleaved input into the processor's per-channel input buffers.
	if (in && pd.numInputs > 0 && pd.inputs) {
		for (int bus = 0; bus < pd.numInputs; ++bus) {
			AudioBusBuffers& busBuf = pd.inputs[bus];
			for (int c = 0; c < busBuf.numChannels; ++c) {
				Sample32* dst = busBuf.channelBuffers32[c];
				if (!dst) continue;
				int srcChan = c % (numChannels > 0 ? numChannels : 1);
				for (int s = 0; s < numSamples; ++s)
					dst[s] = in[s * numChannels + srcChan];
			}
		}
	}

	tresult res = processor->process (pd);
	if (res != kResultOk) return 0;

	// Copy the processor's output buffers back into the interleaved output.
	if (out && pd.numOutputs > 0 && pd.outputs) {
		for (int bus = 0; bus < pd.numOutputs; ++bus) {
			AudioBusBuffers& busBuf = pd.outputs[bus];
			for (int c = 0; c < busBuf.numChannels; ++c) {
				Sample32* src = busBuf.channelBuffers32[c];
				int dstChan = c % (numChannels > 0 ? numChannels : 1);
				for (int s = 0; s < numSamples; ++s)
					out[s * numChannels + dstChan] = src ? src[s] : 0.f;
			}
		}
	}

	return numChannels;
}

int VstHost::processAll (const float* in, float* mix, int numSamples, int numChannels) {
	if (!mix || numSamples <= 0 || numChannels <= 0) return 0;
	// Snapshot the instance list (id + shared_ptr) so process() can be called
	// without re-locking impl_->mutex per instance.
	std::vector<std::pair<int, std::shared_ptr<PluginInstance>>> snapshot;
	{
		std::lock_guard<std::mutex> g (impl_->mutex);
		snapshot.reserve (impl_->instances.size ());
		for (auto& [id, inst] : impl_->instances) {
			if (inst && inst->active) snapshot.emplace_back (id, inst);
		}
	}
	if (snapshot.empty ()) return 0;

	// Process into the instance's own output buffer, then mix into @mix. This
	// keeps the scratch buffer off the caller's stack and lets several
	// instances accumulate (instruments and effects both add to the mix).
	std::vector<float> scratch ((size_t)numSamples * numChannels, 0.f);
	int done = 0;
	for (auto& [id, inst] : snapshot) {
		scratch.assign ((size_t)numSamples * numChannels, 0.f);
		if (process (id, in, scratch.data (), numSamples, numChannels) == 0) continue;
		for (size_t i = 0; i < scratch.size (); ++i) mix[i] += scratch[i];
		++done;
	}
	return done;
}

} // namespace printpiano