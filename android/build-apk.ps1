<#
  一条命令出 APK。

  首次（或内核副本更新后）：
      ./build-apk.ps1 -BuildKernel
  日常只改 Kotlin/Compose：
      ./build-apk.ps1

  本机工具链全部在 D 盘，路径可以用环境变量覆盖：
      BINTIER_JDK / BINTIER_SDK / BINTIER_GRADLE / BINTIER_EASYTIER
#>
param(
    [switch]$BuildKernel,
    [switch]$Release
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

$jdk    = if ($env:BINTIER_JDK)    { $env:BINTIER_JDK }    else { 'D:\dev\jdk21' }
$sdk    = if ($env:BINTIER_SDK)    { $env:BINTIER_SDK }    else { 'D:\dev\android-sdk' }
$gradle = if ($env:BINTIER_GRADLE) { $env:BINTIER_GRADLE } else { 'D:\dev\gradle-8.9' }
$et     = if ($env:BINTIER_EASYTIER) { $env:BINTIER_EASYTIER } else { 'D:\dev\easytier' }
$kcp    = 'D:\dev\kcp-sys-patched'
$mingw  = 'D:\tools\mingw64\bin'
$protoc = 'D:\dev\protoc\bin'
$clang  = 'D:\dev\libclang\libclang-18.1.1.data\platlib\clang\native'
$cargoTools = 'D:\dev\cargo-tools\bin'

foreach ($p in @($jdk, $sdk, $gradle)) {
    if (-not (Test-Path $p)) { throw "缺少工具链: $p" }
}

$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_NDK_HOME = (Get-ChildItem "$sdk\ndk" -Directory | Sort-Object Name | Select-Object -Last 1).FullName
$env:GRADLE_USER_HOME = 'D:\dev\gradle-home'
$env:PATH = "$cargoTools;$mingw;$protoc;" + $env:PATH
$env:PROTOC = "$protoc\protoc.exe"
$env:LIBCLANG_PATH = $clang
# 本机没有 MSVC：必须走 gnu 工具链（rust-toolchain.toml 里 pin 的是 msvc）
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-gnu'

if ($BuildKernel) {
    if (-not (Test-Path $et)) { throw "找不到 EasyTier 源码: $et" }
    if (-not (Test-Path $kcp)) { throw "找不到打过补丁的 kcp-sys: $kcp（见 README 第 2 条）" }

    $buildRs = Join-Path $kcp 'build.rs'
    if (-not (Select-String -Path $buildRs -Pattern 'ANDROID_NDK_HOME' -Quiet)) {
        Write-Host '==> 给 kcp-sys 应用 Android sysroot 补丁'
        Push-Location $kcp
        git apply "$root\patches\kcp-sys-android-sysroot.patch"
        Pop-Location
    }

    $etToml = Join-Path $et 'Cargo.toml'
    if (-not (Select-String -Path $etToml -Pattern 'kcp-sys-patched' -Quiet)) {
        Write-Host '==> 给 EasyTier 加 kcp-sys 本地补丁入口'
        Add-Content -Path $etToml -Value "`n[patch.`"https://github.com/EasyTier/kcp-sys.git`"]`nkcp-sys = { path = `"$($kcp -replace '\\','/')`" }`n"
    }

    Push-Location $et
    Write-Host '==> 交叉编译 easytier-ffi (arm64-v8a)'
    cargo ndk -t arm64-v8a build --release -p easytier-ffi
    if ($LASTEXITCODE -ne 0) { throw 'easytier-ffi 编译失败' }

    Write-Host '==> 交叉编译 easytier-android-jni (arm64-v8a)'
    cargo ndk -t arm64-v8a build --release -p easytier-android-jni
    if ($LASTEXITCODE -ne 0) { throw 'easytier-android-jni 编译失败' }
    Pop-Location

    $abi = Join-Path $root 'app\src\main\jniLibs\arm64-v8a'
    New-Item -ItemType Directory -Force -Path $abi | Out-Null
    Copy-Item "$et\target\aarch64-linux-android\release\libeasytier_android_jni.so" $abi -Force
    Copy-Item "$et\target\aarch64-linux-android\release\libeasytier_ffi.so" $abi -Force
    Write-Host "==> 内核库已复制到 $abi"
}

$so = Join-Path $root 'app\src\main\jniLibs\arm64-v8a\libeasytier_android_jni.so'
if (-not (Test-Path $so)) { throw '缺少 libeasytier_android_jni.so，先跑 ./build-apk.ps1 -BuildKernel' }

$task = if ($Release) { 'assembleRelease' } else { 'assembleDebug' }
Push-Location $root
& "$gradle\bin\gradle.bat" $task --no-daemon
if ($LASTEXITCODE -ne 0) { throw "gradle $task 失败" }
Pop-Location

$apk = if ($Release) {
    "$root\app\build\outputs\apk\release\app-release-unsigned.apk"
} else {
    "$root\app\build\outputs\apk\debug\app-debug.apk"
}
Write-Host "`nAPK: $apk"
