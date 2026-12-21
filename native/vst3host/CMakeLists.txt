# -----------------------------------------------------------------------------
# PrintPiano VST3 Host - CMake build
#
# Builds the native host executable that loads user VST3 plug-ins and exposes
# them to the browser app over WebSocket. Links against the prebuilt Steinberg
# VST3 SDK hosting libraries (base / pluginterfaces / sdk_common / sdk_hosting),
# which are MIT-licensed.
#
# The SDK is NOT committed to this repository. It lives at .orch/vst3sdk/sdk
# (see native/vst3host/README.md for the build instructions). This CMake script
# consumes the SDK as: include dirs + prebuilt .lib files. It does NOT
# add_subdirectory() the SDK (that would pull the validator and is slow).
#
# Usage:
#   cmake -S native/vst3host -B build ^
#         -DVST3_SDK_PATH=<path-to-vst3sdk/sdk> ^
#         -DVST3_SDK_LIB_DIR=<path-to-built-sdk-libs>
#   cmake --build build --config Release
# -----------------------------------------------------------------------------
cmake_minimum_required (VERSION 3.20)

project (printpiano_vst3_host LANGUAGES CXX)

set (CMAKE_CXX_STANDARD 17)
set (CMAKE_CXX_STANDARD_REQUIRED ON)

if (NOT DEFINED VST3_SDK_PATH)
    message (FATAL_ERROR "VST3_SDK_PATH must point to the Steinberg VST3 SDK 'sdk' directory.")
endif ()

if (NOT DEFINED VST3_SDK_LIB_DIR)
    message (FATAL_ERROR "VST3_SDK_LIB_DIR must point to the directory containing the prebuilt SDK .lib files (base.lib, pluginterfaces.lib, sdk_common.lib, sdk_hosting.lib).")
endif ()

# SDK include root. All SDK headers are included relative to this path, e.g.
#   #include "pluginterfaces/base/funknown.h"
#   #include "public.sdk/source/vst/hosting/module.h"
set (SDK_INCLUDE_DIR "${VST3_SDK_PATH}")

add_executable (vst3host
    src/main.cpp
    src/ws_server.cpp
    src/plugin_host.cpp
    # The SDK's sdk_hosting.lib does NOT include plugprovider.cpp or
    # module_win32.cpp — the upstream samples compile them directly into each
    # host executable. We do the same here.
    "${SDK_INCLUDE_DIR}/public.sdk/source/vst/hosting/plugprovider.cpp"
    "${SDK_INCLUDE_DIR}/public.sdk/source/vst/hosting/module_win32.cpp"
)

target_include_directories (vst3host PRIVATE
    "${SDK_INCLUDE_DIR}"
    include
)

target_compile_definitions (vst3host PRIVATE
    _CRT_SECURE_NO_WARNINGS
    NOMINMAX
    WIN32_LEAN_AND_MEAN
    SMTG_OS_WINDOWS=1
    # The SDK's base.lib was compiled with these; match them to avoid ABI mismatches.
    RELEASE=1
    DEVELOPMENT=0
)

# MSVC: use the SDK's runtime library convention (MultiThreadedDLL for Release).
# The SDK libs were built with /MD (Release), so we must match.
target_compile_options (vst3host PRIVATE
    $<$<CXX_COMPILER_ID:MSVC>:/MP>
)

# Prebuilt SDK libraries (Release configuration). Order matters: sdk_hosting
# depends on sdk_common, which depends on base and pluginterfaces.
target_link_libraries (vst3host PRIVATE
    "${VST3_SDK_LIB_DIR}/sdk_hosting.lib"
    "${VST3_SDK_LIB_DIR}/sdk_common.lib"
    "${VST3_SDK_LIB_DIR}/pluginterfaces.lib"
    "${VST3_SDK_LIB_DIR}/base.lib"
    ws2_32
    ole32
    winmm
    Advapi32
    mmdevapi
)

set_target_properties (vst3host PROPERTIES
    OUTPUT_NAME "printpiano-vst3-host"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}"
)