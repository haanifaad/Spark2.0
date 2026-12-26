# Compiles ScreenDiveNative.cs into engine/screendive-native.exe using built-in Windows .NET Framework csc.exe
# Requires zero external SDKs or Python dependencies.

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$srcFile = Join-Path $scriptDir "ScreenDiveNative.cs"
$outFile = Join-Path $scriptDir "screendive-native.exe"

$windir = if ($env:WINDIR) { $env:WINDIR } else { "C:\Windows" }
$fx = Join-Path $windir "Microsoft.NET\Framework64\v4.0.30319"
$csc = Join-Path $fx "csc.exe"
if (-not (Test-Path $csc)) {
    throw "csc.exe not found at $csc"
}

$wpf = Join-Path $fx "WPF"
$winmdDir = Join-Path $windir "System32\WinMetadata"
$speechDll = Join-Path $wpf "System.Speech.dll"

# Collect WinRT metadata references if available (for offline Windows.Media.Ocr)
$refs = @(
    "$fx\System.dll",
    "$fx\System.Core.dll",
    "$fx\System.Drawing.dll",
    "$fx\System.Windows.Forms.dll",
    "$fx\System.Web.Extensions.dll",
    "$fx\System.Xml.dll",
    "$fx\System.Runtime.WindowsRuntime.dll",
    "$wpf\UIAutomationClient.dll",
    "$wpf\UIAutomationTypes.dll",
    "$wpf\WindowsBase.dll"
)

$winmds = @(
    "Windows.Foundation.winmd",
    "Windows.Globalization.winmd",
    "Windows.Graphics.winmd",
    "Windows.Media.winmd",
    "Windows.Storage.winmd"
)

$defines = @()
if (Test-Path $speechDll) {
    $refs += $speechDll
    $defines += "/define:HAS_SPEECH"
}
$hasWinOcr = $true
foreach ($wm in $winmds) {
    $wmPath = Join-Path $winmdDir $wm
    if (Test-Path $wmPath) {
        $refs += $wmPath
    } else {
        $hasWinOcr = $false
    }
}
if ($hasWinOcr -and (Test-Path "$fx\System.Runtime.WindowsRuntime.dll")) {
    $defines += "/define:HAS_WINRT_OCR"
}

# Build reference flags
$argsList = @(
    "/nologo",
    "/target:exe",
    "/optimize+",
    "/platform:x64",
    "/unsafe+",
    "/out:$outFile"
)
$argsList += $defines
foreach ($r in $refs) {
    if (Test-Path $r) {
        $argsList += "/reference:$r"
    }
}

# System.Runtime facades (live under Facades\ on .NET 4.x; needed by WinRT Task / AsTask bridge)
$facadesDir = Join-Path $fx "Facades"
foreach ($name in @("System.Runtime.dll", "System.Threading.Tasks.dll", "System.IO.dll", "System.Runtime.InteropServices.WindowsRuntime.dll")) {
    $candidate = Join-Path $facadesDir $name
    if (-not (Test-Path $candidate)) { $candidate = Join-Path $fx $name }
    if (Test-Path $candidate) { $argsList += "/reference:$candidate" }
}

$argsList += $srcFile

Write-Host "Compiling ScreenDiveNative.cs (HAS_WINRT_OCR=$hasWinOcr)..."
& $csc $argsList
if ($LASTEXITCODE -ne 0) {
    Write-Warning "WinRT OCR compile returned $LASTEXITCODE; retrying without HAS_WINRT_OCR fallback..."
    $fallbackArgs = $argsList | Where-Object { $_ -ne "/define:HAS_WINRT_OCR" -and -not $_.EndsWith(".winmd") -and -not $_.EndsWith("WindowsRuntime.dll") }
    & $csc $fallbackArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Compilation failed with exit code $LASTEXITCODE"
    }
}

Write-Host "Built $outFile ($((Get-Item $outFile).Length) bytes)"
