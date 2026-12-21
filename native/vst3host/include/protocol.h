//-----------------------------------------------------------------------------
// Project     : PrintPiano VST3 Host
//
// Category    : Host
// Filename    : include/protocol.h
// Description : JSON-over-WebSocket wire protocol between the browser app and
//               the native VST3 host. All messages are single-line JSON objects
//               with a mandatory "type" field.
//
// License     : Apache License 2.0 (see ../../../LICENSE). The VST3 SDK it
//               links against is MIT-licensed (Steinberg Media Technologies
//               GmbH).
//-----------------------------------------------------------------------------
//
// Client -> Host messages:
//   { "type": "hello", "client": "printpiano" }
//   { "type": "scan" }
//   { "type": "load",  "id": <int>, "path": "<abs path to .vst3>" }
//   { "type": "close", "id": <int> }
//   { "type": "note",  "id": <int>, "channel": <0-15>, "note": <0-127>,
//                       "velocity": <0-1>, "gate": <bool> }
//   { "type": "param", "id": <int>, "index": <int>, "value": <0-1> }
//   { "type": "editor","id": <int>, "action": "open"|"close" }
//
// Host -> Client messages:
//   { "type": "hello", "host": "printpiano-vst3-host", "version": "<ver>" }
//   { "type": "scan", "plugins": [ { "id": <int>, "name": ..., "vendor": ...,
//       "category": ..., "path": ..., "hasEditor": <bool>, "isInstrument": <bool> } ] }
//   { "type": "loaded", "id": <int>, "name": ..., "sampleRate": <float>,
//       "blockSize": <int>, "params": [ { "index": <int>, "title": ...,
//           "value": <0-1> } ] }
//   { "type": "closed", "id": <int> }
//   { "type": "param", "id": <int>, "index": <int>, "value": <0-1> }
//   { "type": "editor", "id": <int>, "state": "open"|"closed"|"unavailable" }
//   { "type": "error", "id": <int|null>, "message": ... }
//
//-----------------------------------------------------------------------------

#pragma once

#include <string>

namespace printpiano {

/// Protocol version advertised in the hello handshake.
constexpr const char* kProtocolVersion = "1";
/// Host name advertised in the hello handshake.
constexpr const char* kHostName = "printpiano-vst3-host";

} // namespace printpiano