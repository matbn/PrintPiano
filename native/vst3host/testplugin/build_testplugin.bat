@echo off
rem -------------------------------------------------------------------------
rem PrintPiano TestSine VST3 plug-in - build script (Windows / MSVC)
rem
rem Builds the from-scratch test instrument (Apache-2.0) in this folder and
rem installs it to %LOCALAPPDATA%\Programs\Common\VST3\TestSine.vst3 so the
rem PrintPiano VST3 host can scan and load it for the runtime tests under
rem native\vst3host\tests\.
rem
rem Prerequisites:
rem   - Visual Studio 2022 Build Tools (MSVC x64)
rem   - CMake >= 3.25
rem   - The Steinberg VST3 SDK checked out at .orch\vst3sdk\sdk (MIT license)
rem   - The SDK libraries built at .orch\sdkbuild\build2\lib\Release
rem     (base.lib, pluginterfaces.lib, sdk.lib, sdk_common.lib, sdk_hosting.lib)
rem
rem Usage:  build_testplugin.bat [SDK_PATH] [SDK_LIB_DIR]
rem -------------------------------------------------------------------------
setlocal

set "SCRIPT_DIR=%~dp0"
set "PLUGIN_DIR=%SCRIPT_DIR%."
set "REPO_ROOT=%SCRIPT_DIR%..\..\.."
set "SDK_PATH=%~1"
set "SDK_LIB_DIR=%~2"
set "OUT_DIR=%PLUGIN_DIR%build"
set "INSTALL_DIR=%LOCALAPPDATA%\Programs\Common\VST3"

if "%SDK_PATH%"=="" set "SDK_PATH=%REPO_ROOT%\.orch\vst3sdk\sdk"
if "%SDK_LIB_DIR%"=="" set "SDK_LIB_DIR=%REPO_ROOT%\.orch\sdkbuild\build2\lib\Release"

echo [build] SDK_PATH=%SDK_PATH%
echo [build] SDK_LIB_DIR=%SDK_LIB_DIR%
echo [build] OUT_DIR=%OUT_DIR%

if not exist "%SDK_PATH%" (
    echo [build] ERROR: SDK path not found: %SDK_PATH%
    exit /b 1
)
if not exist "%SDK_LIB_DIR%\sdk.lib" (
    echo [build] ERROR: SDK lib not found: %SDK_LIB_DIR%\sdk.lib
    echo [build]        Build the SDK first - see README.md, VST3 plug-ins.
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

if not exist "%OUT_DIR%" mkdir "%OUT_DIR%"
"%CMAKE%" -S "%PLUGIN_DIR%" -B "%OUT_DIR%" -G "Visual Studio 17 2022" -A x64 ^
    -DVST3_SDK_PATH="%SDK_PATH%" ^
    -DVST3_SDK_LIB_DIR="%SDK_LIB_DIR%"
if errorlevel 1 (
    echo [build] ERROR: TestSine configure failed
    exit /b 1
)
"%CMAKE%" --build "%OUT_DIR%" --config Release
if errorlevel 1 (
    echo [build] ERROR: TestSine build failed
    exit /b 1
)

if not exist "%OUT_DIR%\Release\TestSine.vst3" (
    echo [build] ERROR: TestSine.vst3 was not produced
    exit /b 1
)

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
copy /Y "%OUT_DIR%\Release\TestSine.vst3" "%INSTALL_DIR%\TestSine.vst3" >nul
echo [build] installed: %INSTALL_DIR%\TestSine.vst3
echo [build] DONE
endlocal
