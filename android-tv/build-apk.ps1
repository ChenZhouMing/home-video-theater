param(
  [string]$SdkRoot = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }),
  [string]$JavaHome = $env:JAVA_HOME,
  [string]$KeystorePass = $env:KEYSTORE_PASS,
  [string]$KeyPass = $(if ($env:KEY_PASS) { $env:KEY_PASS } else { $env:KEYSTORE_PASS }),
  [string]$KeyAlias = $(if ($env:KEY_ALIAS) { $env:KEY_ALIAS } else { "homevideotv" })
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($SdkRoot)) {
  throw "Android SDK path not set. Pass -SdkRoot or set ANDROID_HOME / ANDROID_SDK_ROOT."
}
if ([string]::IsNullOrWhiteSpace($JavaHome)) {
  throw "JDK 17 path not set. Pass -JavaHome or set JAVA_HOME."
}
if ([string]::IsNullOrWhiteSpace($KeystorePass)) {
  throw "Keystore password not set. Pass -KeystorePass or set KEYSTORE_PASS environment variable."
}
if ([string]::IsNullOrWhiteSpace($KeyPass)) {
  $KeyPass = $KeystorePass
}
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$AndroidDir = $PSScriptRoot
$BuildDir = Join-Path $AndroidDir "build"
$DistDir = Join-Path $ProjectRoot "dist"
$KeystoreDir = Join-Path $AndroidDir "keystore"
$KeystorePath = Join-Path $KeystoreDir "home-video-tv.jks"

$env:JAVA_HOME = $JavaHome
$env:PATH = "$JavaHome\bin;$env:PATH"

$BuildTools = Join-Path $SdkRoot "build-tools\34.0.0"
$PlatformJar = Join-Path $SdkRoot "platforms\android-34\android.jar"

$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"

if (!(Test-Path $Aapt2) -or !(Test-Path $PlatformJar)) {
  throw "Android SDK tools missing under $SdkRoot. Expected $Aapt2 and $PlatformJar"
}

New-Item -ItemType Directory -Force -Path $BuildDir, "$BuildDir\res_flat", "$BuildDir\gen", "$BuildDir\classes", "$BuildDir\dex", $DistDir, $KeystoreDir | Out-Null

# Ensure a stable signing keystore so future TV APK updates install cleanly over older versions
if (!(Test-Path $KeystorePath)) {
  Write-Host "[1/6] Generating signing keystore..."
  & "$JavaHome\bin\keytool.exe" -genkeypair -v `
    -keystore $KeystorePath `
    -storepass $KeystorePass `
    -keypass $KeyPass `
    -alias $KeyAlias `
    -keyalg RSA -keysize 2048 -validity 10000 `
    -dname "CN=HomeVideoTV, OU=Theater, O=HomeVideo, L=Home, S=LAN, C=CN"
}

Write-Host "[2/6] Compiling Android resources with aapt2..."
& $Aapt2 compile --dir "$AndroidDir\res" -o "$BuildDir\res_compiled.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[3/6] Linking resources and generating R.java..."
& $Aapt2 link `
  -I $PlatformJar `
  --manifest "$AndroidDir\AndroidManifest.xml" `
  --java "$BuildDir\gen" `
  --min-sdk-version 21 `
  --target-sdk-version 34 `
  --version-code 1 `
  --version-name "1.0.0" `
  -o "$BuildDir\unsigned.apk" `
  "$BuildDir\res_compiled.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[4/6] Compiling Java sources with JDK 17..."
$JavaFiles = @(Get-ChildItem -Path "$AndroidDir\src", "$BuildDir\gen" -Filter "*.java" -Recurse | Select-Object -ExpandProperty FullName)
& "$JavaHome\bin\javac.exe" -source 11 -target 11 -encoding UTF-8 `
  -classpath $PlatformJar `
  -d "$BuildDir\classes" `
  $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[5/6] Converting bytecode to DEX with d8..."
$ClassFiles = @(Get-ChildItem -Path "$BuildDir\classes" -Filter "*.class" -Recurse | Select-Object -ExpandProperty FullName)
& $D8 --min-api 21 --lib $PlatformJar --output "$BuildDir\dex" $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# Inject classes.dex into unsigned.apk
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Zip = [System.IO.Compression.ZipFile]::Open("$BuildDir\unsigned.apk", 'Update')
try {
  $Existing = $Zip.GetEntry("classes.dex")
  if ($Existing) { $Existing.Delete() }
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip, "$BuildDir\dex\classes.dex", "classes.dex", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
} finally {
  $Zip.Dispose()
}

Write-Host "[6/6] Zipaligning and signing APK (v1+v2)..."
& $ZipAlign -f -p 4 "$BuildDir\unsigned.apk" "$BuildDir\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$FinalApk = Join-Path $DistDir "home-video-tv.apk"
& $ApkSigner sign `
  --ks $KeystorePath `
  --ks-key-alias $KeyAlias `
  --ks-pass "pass:$KeystorePass" `
  --key-pass "pass:$KeyPass" `
  --v1-signing-enabled true `
  --v2-signing-enabled true `
  --out $FinalApk `
  "$BuildDir\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $ApkSigner verify --print-certs $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$SizeKB = [math]::Round((Get-Item $FinalApk).Length / 1KB, 1)
Write-Host "SUCCESS! Built & verified signed Android TV APK: $FinalApk ($SizeKB KB)"
