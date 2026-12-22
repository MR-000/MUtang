$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ToolsRoot = "D:\android-build-tools"
$JdkBin = Join-Path $ToolsRoot "jdk\bin"
$BuildTools = Join-Path $ToolsRoot "build-tools"
$AndroidJar = Join-Path $ToolsRoot "platform\android.jar"

$Javac = Join-Path $JdkBin "javac.exe"
$Keytool = Join-Path $JdkBin "keytool.exe"
$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"

$env:JAVA_HOME = Join-Path $ToolsRoot "jdk"
$env:PATH = "$JdkBin;$BuildTools;$env:PATH"

$BuildDir = Join-Path $Root "build"
$CompiledRes = Join-Path $BuildDir "compiled_res.zip"
$GenDir = Join-Path $BuildDir "gen"
$ObjDir = Join-Path $BuildDir "obj"
$DexDir = Join-Path $BuildDir "dex"
$UnalignedApk = Join-Path $BuildDir "app-unaligned.apk"
$AlignedApk = Join-Path $BuildDir "app-aligned.apk"
$Keystore = Join-Path $BuildDir "mutang-forwarder.jks"
$OutputApk = "D:\MT\utang\DOC\mutang-gcash-forwarder.apk"

New-Item -ItemType Directory -Force -Path $BuildDir, $GenDir, $ObjDir, $DexDir | Out-Null
New-Item -ItemType Directory -Force -Path "D:\MT\utang\DOC" | Out-Null

Write-Host "[1/6] Compiling Android resources..."
& $Aapt2 compile --dir (Join-Path $Root "res") -o $CompiledRes
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[2/6] Linking resources and generating R.java..."
& $Aapt2 link `
    -I $AndroidJar `
    --manifest (Join-Path $Root "AndroidManifest.xml") `
    --java $GenDir `
    -o $UnalignedApk `
    $CompiledRes
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[3/6] Compiling Java sources..."
$JavaFiles = @()
$JavaFiles += Get-ChildItem -Path (Join-Path $Root "src") -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName
$JavaFiles += Get-ChildItem -Path $GenDir -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName

$LambdaStubs = Join-Path $BuildTools "core-lambda-stubs.jar"
& $Javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath "$AndroidJar;$LambdaStubs" -d $ObjDir $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[4/6] Converting classes to DEX..."
$ClassFiles = Get-ChildItem -Path $ObjDir -Recurse -Filter "*.class" | Select-Object -ExpandProperty FullName
& $D8 --lib $AndroidJar --min-api 24 --output $DexDir $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "[5/6] Packaging DEX into APK and aligning..."
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Zip = [System.IO.Compression.ZipFile]::Open($UnalignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    $ExistingEntry = $Zip.GetEntry("classes.dex")
    if ($null -ne $ExistingEntry) {
        $ExistingEntry.Delete()
    }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip, (Join-Path $DexDir "classes.dex"), "classes.dex") | Out-Null
} finally {
    $Zip.Dispose()
}

if (Test-Path $AlignedApk) {
    Remove-Item -Force $AlignedApk
}
& $ZipAlign -f 4 $UnalignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "[6/6] Signing APK and saving to DOC folder..."
# 키스토어 비밀번호는 보안상 환경변수에서만 읽음
if ([string]::IsNullOrWhiteSpace($env:MUTANG_KEYSTORE_PASS)) {
    Write-Error "환경변수 MUTANG_KEYSTORE_PASS 가 설정되지 않았습니다. 빌드 전에 `$env:MUTANG_KEYSTORE_PASS = '비밀번호' 로 설정한 뒤 다시 실행하세요."
    exit 1
}

if (-not (Test-Path $Keystore)) {
    & $Keytool -genkeypair -v `
        -keystore $Keystore `
        -storetype PKCS12 `
        -alias mutang `
        -keyalg RSA `
        -keysize 2048 `
        -validity 10000 `
        -storepass:env MUTANG_KEYSTORE_PASS `
        -keypass:env MUTANG_KEYSTORE_PASS `
        -dname "CN=MUtang, OU=Payment, O=MUtang, L=Manila, S=NCR, C=PH"
    if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

& $ApkSigner sign `
    --ks $Keystore `
    --ks-key-alias mutang `
    --ks-pass env:MUTANG_KEYSTORE_PASS `
    --key-pass env:MUTANG_KEYSTORE_PASS `
    --out $OutputApk `
    $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

& $ApkSigner verify --print-certs $OutputApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host "BUILD SUCCESS: $OutputApk"
Get-Item $OutputApk | Select-Object FullName, Length, LastWriteTime
