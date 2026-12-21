# -----------------------------------------------------------------------------
# PrintPiano TestSine VST3 plug-in - CMake build
#
# A minimal from-scratch VST3 instrument with a plain Win32 editor window.
# It is used by the runtime tests under native/vst3host/tests/ to prove that
# the PrintPiano VST3 host can load a GUI plug-in, open its native editor
# window and render audio. It is NOT a Steinberg SDK sample; it was written
# for this repository and is released under the Apache License 2.0 (see LICENSE).
#
# Usage (or run build_testplugin.bat which wraps this):
#   cmake -S native/vst3host/testplugin -B native/vst3host/testplugin/build ^
#         -G "Visual Studio 17 2022" -A x64 ^
#         -DVST3_SDK_PATH=<path-to-vst3sdk/sdk> ^
#         -DVST3_SDK_LIB_DIR=<path-to-built-sdk-libs>
#   cmake --build native/vst3host/testplugin/build --config Release
#
# The resulting TestSine.vst3 is copied to
#   %LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3
# by build_testplugin.bat so the host's scan finds it.
# -----------------------------------------------------------------------------
cmake_minimum_required (VERSION 3.20)

project (printpiano_testsine LANGUAGES CXX)

set (CMAKE_CXX_STANDARD 17)
set (CMAKE_CXX_STANDARD_REQUIRED ON)

if (NOT DEFINED VST3_SDK_PATH)
    message (FATAL_ERROR "VST3_SDK_PATH must point to the Steinberg VST3 SDK 'sdk' directory.")
endif ()

if (NOT DEFINED VST3_SDK_LIB_DIR)
    message (FATAL_ERROR "VST3_SDK_LIB_DIR must point to the directory containing the prebuilt SDK .lib files.")
endif ()

set (SDK_INCLUDE "${VST3_SDK_PATH}")
set (SDK_LIB_DIR "${VST3_SDK_LIB_DIR}")

set (SOURCES src/testin.cpp)

# .vst3 is a shared library with a .vst3 extension.
add_library (TestSine MODULE ${SOURCES})

target_include_directories (TestSine PRIVATE
    "${SDK_INCLUDE}"
    "${SDK_INCLUDE}/public.sdk/source"
)

target_link_libraries (TestSine PRIVATE
    "${SDK_LIB_DIR}/sdk.lib"
    "${SDK_LIB_DIR}/sdk_hosting.lib"
    "${SDK_LIB_DIR}/sdk_common.lib"
    "${SDK_LIB_DIR}/pluginterfaces.lib"
    "${SDK_LIB_DIR}/base.lib"
)

# Windows-specific system libraries
target_link_libraries (TestSine PRIVATE
    user32.lib
    gdi32.lib
    ole32.lib
)

set_target_properties (TestSine PROPERTIES
    OUTPUT_NAME "TestSine"
    PREFIX ""
    SUFFIX ".vst3"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/Release"
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/Release"
)

# MSVC MODULE libraries produce .dll files; keep a copy named .vst3.
if (MSVC)
    add_custom_command (TARGET TestSine POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "$<TARGET_FILE:TestSine>"
            "${CMAKE_BINARY_DIR}/Release/TestSine.vst3"
        COMMENT "Creating TestSine.vst3 bundle"
    )
endif ()
