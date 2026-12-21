//------------------------------------------------------------------------
// Project     : PrintPiano
// Filename    : testin.cpp
// Description : Minimal VST3 instrument with a GUI, written from scratch
//               for testing the PrintPiano VST3 host. Apache License 2.0
//               (see LICENSE).
//               It renders a simple sine wave per active note and shows
//               the number of active notes in a small Win32 child window.
//------------------------------------------------------------------------

#include "pluginterfaces/base/funknown.h"
#include "pluginterfaces/base/futils.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivstcontextmenu.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmessage.h"
#include "pluginterfaces/vst/ivstnoteexpression.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/vst/ivstunits.h"
#include "pluginterfaces/vst/vstspeaker.h"
#include "pluginterfaces/vst/vsttypes.h"
#include "public.sdk/source/vst/vstaudioeffect.h"
#include "public.sdk/source/vst/vstbus.h"
#include "public.sdk/source/vst/vsteditcontroller.h"
#include "public.sdk/source/main/pluginfactory.h"

#include <windows.h>
#define _USE_MATH_DEFINES
#include <cmath>
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif
#include <cstring>
#include <vector>

using namespace Steinberg;
using namespace Steinberg::Vst;

//------------------------------------------------------------------------
// TestSineProcessor: a simple sine instrument with a MIDI event input
// and a stereo audio output.
//------------------------------------------------------------------------
static const FUID kProcessorCID (0x5050494E, 0x54455354, 0x53494E45, 0x00000001);
static const FUID kControllerCID (0x5050494E, 0x54455354, 0x53494E45, 0x00000002);

struct Voice
{
	int16 note = 0;
	double phase = 0.0;
};

class TestSineProcessor : public AudioEffect
{
public:
	TestSineProcessor ()
	{
		setControllerClass (kControllerCID);
	}

	tresult PLUGIN_API initialize (FUnknown* context) SMTG_OVERRIDE
	{
		AudioEffect::initialize (context);
		addEventInput (STR16 ("MIDI In"), 16);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		return kResultTrue;
	}

	tresult PLUGIN_API setupProcessing (ProcessSetup& setup) SMTG_OVERRIDE
	{
		AudioEffect::setupProcessing (setup);
		sampleRate_ = setup.sampleRate;
		return kResultTrue;
	}

	tresult PLUGIN_API process (ProcessData& data) SMTG_OVERRIDE
	{
		// --- consume MIDI events
		IEventList* events = data.inputEvents;
		if (events)
		{
			int32 count = events->getEventCount ();
			for (int32 i = 0; i < count; ++i)
			{
				Event e;
				events->getEvent (i, e);
				if (e.type == Event::kNoteOnEvent)
				{
					// velocity 0 means note off
					if (e.noteOn.velocity > 0.f)
					{
						Voice v;
						v.note = e.noteOn.pitch;
						v.phase = 0.0;
						voices_.push_back (v);
					}
					else
					{
						killNote (e.noteOn.pitch);
					}
				}
				else if (e.type == Event::kNoteOffEvent)
				{
					killNote (e.noteOff.pitch);
				}
			}
		}

		// --- render
		AudioBus* bus = getAudioOutput (0);
		if (!bus)
			return kResultFalse;

		int32 numSamples = data.numSamples;
		int32 numChannels = data.outputs ? data.outputs->numChannels : 2;
		int32 numVoices = (int32)voices_.size ();
		if (numChannels != 2)
			numChannels = 2; // hard requirement of this test plugin

		float* out[2];
		for (int32 c = 0; c < 2; ++c)
			out[c] = data.outputs->channelBuffers32[c];

		for (int32 i = 0; i < numSamples; ++i)
		{
			float mix = 0.f;
			for (int32 v = 0; v < numVoices; ++v)
			{
				Voice& voice = voices_[v];
				double freq = 440.0 * std::pow (2.0, (double)(voice.note - 69) / 12.0);
				mix += (float)std::sin (voice.phase);
				voice.phase += 2.0 * M_PI * freq / (double)sampleRate_;
				if (voice.phase > 2.0 * M_PI)
					voice.phase -= 2.0 * M_PI;
			}
			if (numVoices > 0)
			{
				mix /= (float)numVoices;
				mix *= 0.4f; // keep it modest
			}
			out[0][i] = mix;
			out[1][i] = mix;
		}
		return kResultTrue;
	}

	static FUnknown* createInstance (void*)
	{
		return (IAudioProcessor*)new TestSineProcessor ();
	}

public:
	int voiceCount () const { return (int)voices_.size (); }

private:
	void killNote (int16 pitch)
	{
		for (auto it = voices_.begin (); it != voices_.end (); ++it)
		{
			if (it->note == pitch)
			{
				voices_.erase (it);
				return;
			}
		}
	}

	double sampleRate_ = 44100.0;
	std::vector<Voice> voices_;

	OBJ_METHODS (TestSineProcessor, AudioEffect)
	DEFINE_INTERFACES
		DEF_INTERFACE (IAudioProcessor)
	END_DEFINE_INTERFACES (AudioEffect)
	REFCOUNT_METHODS (AudioEffect)
};

//------------------------------------------------------------------------
// TestSineView: a plain Win32 child window showing the number of voices.
//------------------------------------------------------------------------
class TestSineView : public FObject, public IPlugView
{
public:
	TestSineView (TestSineProcessor* proc)
	: processor_ (proc)
	{}

	//------------------------------------------------------------------------
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) SMTG_OVERRIDE
	{
		return strcmp (type, kPlatformTypeHWND) == 0 ? kResultTrue : kResultFalse;
	}

	tresult PLUGIN_API attached (void* parent, FIDString type) SMTG_OVERRIDE
	{
		if (strcmp (type, kPlatformTypeHWND) != 0 || !parent)
			return kResultFalse;
		parent_ = (HWND)parent;

		HINSTANCE inst = (HINSTANCE)GetModuleHandleW (nullptr);
		hwnd_ = CreateWindowExW (
			0, L"EDIT", L"",
			WS_CHILD | WS_VISIBLE | ES_CENTER | ES_READONLY | ES_AUTOHSCROLL,
			10, 10, 460, 100, parent_, nullptr, inst, nullptr);
		if (!hwnd_)
			return kResultFalse;

		UpdateLabel ();
		return kResultTrue;
	}

	tresult PLUGIN_API removed () SMTG_OVERRIDE
	{
		if (hwnd_)
		{
			DestroyWindow (hwnd_);
			hwnd_ = nullptr;
		}
		parent_ = nullptr;
		return kResultTrue;
	}

	tresult PLUGIN_API getSize (ViewRect* size) SMTG_OVERRIDE
	{
		if (!size)
			return kResultFalse;
		size->left = 0;
		size->top = 0;
		size->right = 480;
		size->bottom = 120;
		return kResultTrue;
	}

	tresult PLUGIN_API onSize (ViewRect* /*newSize*/) SMTG_OVERRIDE
	{
		if (hwnd_)
		{
			RECT rc;
			GetClientRect (hwnd_, &rc);
			UpdateLabel ();
		}
		return kResultTrue;
	}

	tresult PLUGIN_API canResize () SMTG_OVERRIDE { return kResultFalse; }

	tresult PLUGIN_API onFocus (TBool /*state*/) SMTG_OVERRIDE { return kResultTrue; }

	tresult PLUGIN_API onKeyDown (char16, int16, int16) SMTG_OVERRIDE { return kResultFalse; }
	tresult PLUGIN_API onKeyUp (char16, int16, int16) SMTG_OVERRIDE { return kResultFalse; }
	tresult PLUGIN_API onWheel (float) SMTG_OVERRIDE { return kResultFalse; }
	tresult PLUGIN_API setFrame (IPlugFrame*) SMTG_OVERRIDE { return kResultTrue; }
	tresult PLUGIN_API checkSizeConstraint (ViewRect*) SMTG_OVERRIDE { return kResultFalse; }

	//------------------------------------------------------------------------
	void UpdateLabel ()
	{
		if (!hwnd_)
			return;
		wchar_t text[64];
		int count = processor_ ? processor_->voiceCount () : 0;
		wsprintfW (text, L"PrintPiano TestSine: %d note(s)", count);
		SetWindowTextW (hwnd_, text);
	}

	//------------------------------------------------------------------------
	DECLARE_CLASS_IID (IPlugView, 0, 0, 0, 0)

	OBJ_METHODS (TestSineView, FObject)
	DEFINE_INTERFACES
		DEF_INTERFACE (IPlugView)
	END_DEFINE_INTERFACES (FObject)
	REFCOUNT_METHODS (FObject)

private:
	TestSineProcessor* processor_;
	HWND hwnd_ = nullptr;
	HWND parent_ = nullptr;
};

//------------------------------------------------------------------------
// TestSineController
//------------------------------------------------------------------------
class TestSineController : public EditController
{
public:
	TestSineController ()
	{
	}

	tresult PLUGIN_API initialize (FUnknown* context) SMTG_OVERRIDE
	{
		EditController::initialize (context);
		return kResultTrue;
	}

	IPlugView* PLUGIN_API createView (FIDString name) SMTG_OVERRIDE
	{
		if (strcmp (name, ViewType::kEditor) == 0)
			return new TestSineView (nullptr);
		return nullptr;
	}

	static FUnknown* createInstance (void*)
	{
		return (IEditController*)new TestSineController ();
	}

	OBJ_METHODS (TestSineController, EditController)
	DEFINE_INTERFACES
		DEF_INTERFACE (IEditController)
	END_DEFINE_INTERFACES (EditController)
	REFCOUNT_METHODS (EditController)
};

//------------------------------------------------------------------------
// Class IDs and factory
//------------------------------------------------------------------------


BEGIN_FACTORY_DEF ("PrintPiano", "https://github.com/matbn/PrintPiano", "mailto:dev@printpiano.local")

	DEF_CLASS2 (INLINE_UID_FROM_FUID (kProcessorCID),
				PClassInfo::kManyInstances,
				kVstAudioEffectClass,
				"TestSine",
				Vst::kDistributable,
				"Synth|Test",
				"1.0.0.0",
				kVstVersionString,
				TestSineProcessor::createInstance)

	DEF_CLASS2 (INLINE_UID_FROM_FUID (kControllerCID),
				PClassInfo::kManyInstances,
				kVstComponentControllerClass,
				"TestSine Controller",
				0,
				"",
				"1.0.0.0",
				kVstVersionString,
				TestSineController::createInstance)

END_FACTORY