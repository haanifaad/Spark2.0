# SPARK 2.0 — Multi-Platform Distribution & Signing Guide

Product: **SPARK** | Version: **SPARK 2.0** | Developer: **Haani** | Organization: **Zohin-X**

## Workflows Overview

| Workflow | Purpose | Runner(s) |
|---|---|---|
| `.github/workflows/build-windows.yml` | Windows x64 NSIS installer + Portable exe | `windows-2025` |
| `.github/workflows/reusable-desktop-macos.yml` | macOS ARM64 & Intel x64 DMG/ZIP | `macos-15`, `macos-15-intel` |
| `.github/workflows/reusable-desktop-linux.yml` | Linux x64 & ARM64 AppImage | `ubuntu-24.04`, `ubuntu-24.04-arm` |
| `.github/workflows/reusable-mobile-android.yml` | Android APK/AAB + Wear OS APK/AAB | `ubuntu-24.04` |
| `.github/workflows/reusable-mobile-ios.yml` | iOS/iPadOS/watchOS Simulator bundle (or signed IPA when Apple secrets exist) | `macos-26` (Xcode 26) |
| `.github/workflows/reusable-extensions-and-web.yml` | Chrome Extension, Obsidian Plugin, Web, Landing, Status bundles | `ubuntu-24.04` |
| `.github/workflows/reusable-self-hosted-docker.yml` | Linux x64 self-hosted Docker image + Compose file | `ubuntu-24.04` |
| `.github/workflows/release-platforms.yml` | Orchestrator that builds all platforms, computes `SHA256SUMS.txt`, and attaches to release | `ubuntu-24.04` (publish) |
| `.github/workflows/publish-from-run.yml` | Attaches verified artifacts from an existing completed workflow run to a release tag | `ubuntu-24.04` |

## Installation Instructions

### Windows 10/11 (x64)
- Installer: download `SPARK-Setup-x64.exe` and run it.
- Portable: download `SPARK-Portable-x64.exe` and run directly.
- Verify checksum:
  ```powershell
  Get-FileHash .\SPARK-Setup-x64.exe -Algorithm SHA256
  ```

### macOS 13+ (Apple Silicon & Intel — currently unsigned)
- Download `SPARK-macOS-arm64.dmg` (Apple Silicon) or `SPARK-macOS-x64.dmg` (Intel).
- Drag `SPARK.app` to `/Applications`.
- Because these initial builds are unsigned/un-notarized, remove the quarantine attribute before first launch if Gatekeeper blocks it:
  ```bash
  xattr -dr com.apple.quarantine /Applications/SPARK.app
  ```

### Linux (x64 & ARM64)
- Download `SPARK-Linux-x64.AppImage` or `SPARK-Linux-arm64.AppImage`.
- Make executable and launch (`fuse3` / `fusermount3`):
  ```bash
  chmod +x SPARK-Linux-*.AppImage
  ./SPARK-Linux-*.AppImage
  ```
- Note: `SPARK-Linux-arm64.AppImage` excludes the optional Remote Desktop runtime (not published for Linux ARM64 in `native-runtime.lock.json`).

### Android & Wear OS (Testing builds)
- Download `SPARK-Android-testing.apk` or `SPARK-WearOS-testing.apk` for sideload testing only.
- These builds are **not** signed with a Zohin-X production Play Store keystore.

### Chrome Extension & Obsidian Plugin
- **Chrome Extension:** Unzip `SPARK-Chrome-Extension.zip`, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
- **Obsidian Plugin:** Unzip `SPARK-Obsidian-Plugin.zip` into `<vault>/.obsidian/plugins/openbot/` and enable it in Obsidian Community Plugins settings.

### Self-Hosted Docker (`linux/amd64`)
```bash
docker load -i SPARK-Docker-linux-x64.tar.gz
docker compose -f SPARK-docker-compose.yaml up -d
```

## Enabling Production Code Signing

No private keys, certificates, or keystores are stored in this repository. Configure GitHub Actions Repository Secrets when Zohin-X credentials are ready:

### Android / Wear OS Release Signing
- `ANDROID_KEYSTORE_BASE64`: Base64-encoded `.jks` / `.keystore`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

When all secrets are present, `reusable-mobile-android.yml` outputs signed `SPARK-Android.apk`, `SPARK-Android.aab`, `SPARK-WearOS.apk`, and `SPARK-WearOS.aab`.

### Windows Code Signing (Azure Trusted Signing or PFX)
`.github/workflows/build-windows.yml` automatically detects which signing method is configured and falls back cleanly to unsigned builds if secrets are omitted.

Option A — **Azure Trusted Signing** (uses `electron-builder.windows-signing.yml`):
- `AZURE_SIGNING_PUBLISHER_NAME`
- `AZURE_SIGNING_ENDPOINT`
- `AZURE_SIGNING_ACCOUNT_NAME`
- `AZURE_SIGNING_CERT_PROFILE_NAME`
- `AZURE_TENANT_ID`
- `AZURE_CLIENT_ID`
- `AZURE_CLIENT_SECRET`

Option B — **Authenticode PFX Certificate**:
- `WINDOWS_CSC_LINK` (Base64-encoded `.pfx` or URL)
- `WINDOWS_CSC_KEY_PASSWORD`

### Apple iOS / iPadOS / watchOS & macOS Signing
`.github/workflows/reusable-desktop-macos.yml` signs into a temporary keychain and notarizes automatically when secrets are set, otherwise builds unsigned binaries (`--allow-unsigned`).

Required for **macOS Developer ID signing**:
- `APPLE_CERT_P12_BASE64` (Base64-encoded Developer ID Application `.p12`)
- `APPLE_CERT_PASSWORD`
- `APPLE_SIGNING_IDENTITY` (e.g. `Developer ID Application: Zohin-X (TEAMID)`)

Optional for **macOS Notarization** (choose one pair):
- App Store Connect API Key: `APPLE_API_KEY_BASE64`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`
- Apple ID: `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`

Required for **iOS / iPadOS / watchOS device IPAs**:
- `APPLE_CERT_P12_BASE64`
- `IOS_PROVISIONING_PROFILE_BASE64`
