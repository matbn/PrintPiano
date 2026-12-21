@echo off
rem -------------------------------------------------------------------------
rem PrintPiano VST3 Host - build script (Windows / MSVC)
rem
rem Prerequisites:
rem   - Visual Studio 2022 Build Tools (MSVC x64)
rem   - CMake >= 3.25
rem   - The Steinberg VST3 SDK checked out at .orch\vst3sdk\sdk (MIT license)
rem   - The SDK hosting libraries already built (see .orch\sdkbuild\*.bat)
rem
rem This script does NOT rebuild the SDK. It assumes the SDK libs are already
rem compiled at .orch\sdkbuild\build\lib\Release\ (base.lib, pluginterfaces.lib,
rem sdk_common.lib, sdk_hosting.lib). To rebuild the SDK, run the scripts in
rem .orch\sdkbuild\ (gen2.bat, build_sdk.bat).
rem
rem Usage:  build_host.bat [SDK_PATH] [SDK_LIB_DIR] [OUTPUT_DIR]
rem -------------------------------------------------------------------------
setlocal

set "SCRIPT_DIR=%~dp0"
set "HOST_DIR=%SCRIPT_DIR%."
set "REPO_ROOT=%SCRIPT_DIR%..\.."
set "SDK_PATH=%~1"
set "SDK_LIB_DIR=%~2"
set "OUT_DIR=%~3"

if "%SDK_PATH%"=="" set "SDK_PATH=%REPO_ROOT%\.orch\vst3sdk\sdk"
if "%SDK_LIB_DIR%"=="" set "SDK_LIB_DIR=%REPO_ROOT%\.orch\sdkbuild\build\lib\Release"
if "%OUT_DIR%"=="" set "OUT_DIR=%HOST_DIR%build"

echo [build] SDK_PATH=%SDK_PATH%
echo [build] SDK_LIB_DIR=%SDK_LIB_DIR%
echo [build] OUT_DIR=%OUT_DIR%

if not exist "%SDK_PATH%" (
    echo [build] ERROR: SDK path not found: %SDK_PATH%
    exit /b 1
)
if not exist "%SDK_LIB_DIR%\sdk_hosting.lib" (
    echo [build] ERROR: SDK hosting lib not found: %SDK_LIB_DIR%\sdk_hosting.lib
    echo [build]        Build the SDK first (see .orch\sdkbuild\build_sdk.bat).
    exit /b 1
)

rem --- Locate vcvars64 ---
set "VCVARS="
if exist "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if exist "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
if exist "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat" set "VCVARS=C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat"
if "%VCVARS%"=="" (
    echo [build] ERROR: vcvars64.bat not found. Install VS 2022 Build Tools.
    exit /b 1
)
call "%VCVARS%" >nul 2>&1
if errorlevel 1 (
    echo [build] ERROR: failed to run vcvars64.bat
    exit /b 1
)

rem --- Locate cmake ---
set "CMAKE=cmake"
where cmake >nul 2>&1
if errorlevel 1 (
    for /f "delims=" %%i in ('python -c "import cmake,os;print(os.path.join(cmake.CMAKE_BIN_DIR,'cmake.exe'))" 2^>nul') do set "CMAKE=%%i"
)
echo [build] Using cmake: %CMAKE%

rem --- Build the host executable ---
if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"
"%CMAKE%" -S "%HOST_DIR%" -B "%OUT_DIR%" -G "Visual Studio 17 2022" -A x64 ^
    -DVST3_SDK_PATH="%SDK_PATH%" ^
    -DVST3_SDK_LIB_DIR="%SDK_LIB_DIR%"
if errorlevel 1 (
    echo [build] ERROR: host configure failed
    exit /b 1
)
"%CMAKE%" --build "%OUT_DIR%" --config Release
if errorlevel 1 (
    echo [build] ERROR: host build failed
    exit /b 1
)

echo [build] DONE
endlocal