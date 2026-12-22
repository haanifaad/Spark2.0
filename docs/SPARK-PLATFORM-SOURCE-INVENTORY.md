# SPARK 2.0 — Complete Multi-Platform Source Availability Inventory

> **Scope & Method:** Read-only repository audit of every target platform, integration, runtime dependency, build script, and CI/CD workflow in the SPARK 2.0 repository (`c:\Users\Haani\Documents\Spark 2.0\Spark`). Every classification and file reference below is verified directly against files inspected on disk and live CI/release outputs.

---

## Classification Legend

| Code | Meaning |
|---|---|
| **A** | Complete source code and build configuration available in the repository. |
| **B** | Application and/or native module source available, but native project generation (`expo prebuild`) and platform SDKs (Xcode/Android SDK) are required at build time. |
| **C** | Partial source or partial architecture coverage available. |
| **D** | Configuration/manifest/documentation directory only; runtime implementation lives elsewhere in the monorepo. |
| **E** | Depends on external third-party platform services, developer accounts, secrets, or hosted infrastructure. |
| **F** | Not present in repository for the specified architecture/target. |

---

## 1. Platform-by-Platform Summary Matrix

| # | Platform | Class | Independent Build & Distribute? | Source / Directory | Verified Build Path |
|---|---|---|---|---|---|
| 1a | **Windows x64** | **A** | **Yes** | `src/main/start.ts`, `src/renderer/`, `electron-builder.yml` | Verified locally & in GitHub Actions (`v2.0.0`) |
| 1b | **Windows ARM64** | **C / F** | **No** (no ARM64 target or native binaries) | Shared Electron TS source only; no `win32-arm64` native runtime pins | None (`electron-builder.yml`, `native-runtime.lock.json` omit `win32-arm64`) |
| 2 | **macOS (Apple Silicon & Intel)** | **A** (+**E** for signing) | **Yes** (requires macOS hardware/runner; Apple cert for signing/notarization) | `src/main/`, `build/macos/`, `electron-builder.yml` | `dist:mac` / `package`, `.github/workflows/release.yml` (`macos`) |
| 3a | **Linux x64** | **A** | **Yes** | `src/main/`, `build/linux/`, `electron-builder.yml`, `nix/`, `docker/` | `dist:linux` / `package:linux`, `.github/workflows/release.yml` (`linux`) |
| 3b | **Linux ARM64** | **C** (no Remote Desktop runtime) | **Partial** (AppImage + Voice + CUA build; Remote Desktop runtime absent) | `src/main/`, `electron-builder.yml`, `package.json` (`dist:linux:arm64`) | `dist:linux:arm64`, `.github/workflows/release.yml` (`linux` arm64) |
| 4 | **Android** | **B** (+**E** for Play/FCM) | **Yes** (with Android SDK + JDK or EAS; Play/FCM keys for store/push) | `apps/mobile/src/`, `apps/mobile/modules/*/android/`, `apps/mobile/plugins/` | `expo prebuild` + Gradle / EAS, `.github/workflows/release-android.yml` |
| 5 | **iOS** | **B** (+**E** for Apple signing) | **Partial** (requires macOS + Xcode + Zohin-X Apple Developer Team/certs) | `apps/mobile/src/`, `apps/mobile/modules/*/ios/`, `apps/mobile/targets/` | `expo prebuild` + Xcode / EAS, `.github/workflows/release-ios.yml` |
| 6 | **iPadOS** | **B** (+**E** for Apple signing) | **Partial** (universal tablet target inside iOS app; needs macOS + Xcode + Apple certs) | `apps/mobile/app.json` (`supportsTablet: true`), `apps/mobile/src/` | Same build pipeline as iOS (`com.zohinx.spark.mobile`) |
| 7 | **watchOS** | **B** (+**E** for Apple signing) | **Partial** (companion target embedded in iOS build; needs macOS + Xcode + Apple certs) | `apps/mobile/targets/watch/`, `apps/mobile/targets/watch-complication/` | `@bacons/apple-targets` via `expo prebuild` + Xcode (`release-ios.yml`) |
| 8 | **Wear OS** | **B** (+**E** for Play Track) | **Yes** (APK/AAB via `:wear:bundleRelease` after `expo prebuild` + Android SDK) | `apps/mobile/wear/` (Kotlin/Compose), `apps/mobile/modules/watch/android/` | Gradle `:wear:bundleRelease` via `with-wear-app.js`, `eas.json` (`wear-production`) |
| 9 | **Web application** | **A** (+**E** for CF hosting) | **Yes** (static bundle builds locally; hosted deploy needs Cloudflare Workers/Auth API) | `apps/web/`, `apps/landing/`, `apps/status/`, `apps/auth-api/` | `bun run --cwd apps/auth-api build:web` / `apps/web/vite.config.ts` |
| 10 | **Browser extension** | **A** (+**E** for CWS/backend) | **Yes** (unpacked/zip MV3 bundle builds locally; Web Store needs CWS creds + domain update) | `apps/browser-extension/` | `bun run --cwd apps/browser-extension build`, `release-extension.yml` |
| 11 | **Slack integration** | **A** (code) + **D** (`apps/slack-app`) + **E** | **No standalone binary** (runs in host + `remote/api` + `auth-api`; needs Slack App + secrets) | Manifest: `apps/slack-app/`; Code: `src/backend/messaging/slack/`, `remote/api/` | Tested via desktop/Signal pipelines (`SLACK_*` secrets required) |
| 12 | **Discord integration** | **A** (code) + **D** (`apps/discord-app`) + **E** | **No standalone binary** (runs in host + `remote/api` + `auth-api`; needs Discord Bot + secrets) | Docs: `apps/discord-app/`; Code: `src/backend/messaging/discord/`, `remote/api/` | Tested via desktop/Signal pipelines (`DISCORD_*` secrets required) |
| 13 | **Telegram integration** | **A** (code) + **D** (`apps/telegram-app`) + **E** | **No standalone binary** (runs in host + `remote/api` + `auth-api`; needs BotFather token + Signal webhook) | Docs: `apps/telegram-app/`; Code: `src/backend/messaging/telegram/`, `remote/api/` | Tested via desktop/Signal pipelines (`TELEGRAM_*` secrets required) |
| 14 | **Obsidian integration** | **A** | **Yes** (builds standalone plugin bundle + zip directly) | `apps/obsidian-plugin/` | `bun run --cwd apps/obsidian-plugin build` (`esbuild` -> `dist/openbot/`) |
| 15 | **Backend / self-hosted server** | **A** (+**E** for auth/providers) | **Yes** (Docker image, Nix package, Signal Relay & CLI host sources complete) | `remote/api/`, `docker/`, `nix/`, `resources/hosting/`, `src/main/` | `remote:up`, `docker/Dockerfile`, `.github/workflows/release.yml` (`docker`) |
| 16 | **Cloud infrastructure** | **A** (Workers) + **E** (Cloud/Secrets) | **Partial** (full Worker/D1/R2 code present, but bound to upstream domains, IDs, & missing `.env.keys`) | `apps/auth-api/`, `apps/site-router/`, `apps/mobile-updates/`, `apps/landing/`, `apps/web/` | `wrangler.jsonc` per Worker; requires re-provisioning Cloudflare/AWS/Stripe/DNS |

---

## 2. Detailed Platform Audit

### 1. Windows x64 / ARM64

- **Source directory:** `src/main/`, `src/preload/`, `src/renderer/`, `src/backend/`, `packages/*`, `build/`
- **Main entry point:** `src/main/start.ts` -> bundled to `out/main/start.js` (`package.json:98`), loading `src/main/index.ts`.
- **Languages & frameworks:** TypeScript, Electron `45.8.1`, SolidJS `2.0.3`, Vite / `electron-vite` `6.0.0`, Tailwind CSS, Bun, Node.js (`>=24.0.0`), NSIS (`electron-builder` `26.18.0`).
- **Native source / runtime availability:**
  - **x64:** Prebuilt signed/checksum-pinned binaries fetched at build time from `native-runtime.lock.json` and `scripts/prepare-voice.ts`: `sherpa-onnx-win-x64@2.0.3` + `silero_vad_v5.onnx`, Sunshine + Moonlight Web Stream (`remote-desktop-runtime-win32-x64.tar.gz`, GPL-3.0 sources bundled), `cua-driver-rs` `0.73.7` (`cua-driver.exe`), plus native npm prebuilds `@lydell/node-pty-win32-x64`, `@koromix/koffi`, `@indutny/simple-windows-notifications`.
  - **ARM64:** **Missing (`C / F`).** `electron-builder.yml:148-153` targets `nsis`/`portable` for `x64` only; `scripts/prepare-voice.ts:30-56` (`RUNTIME_PACKAGES`) has no `win32-arm64`; `native-runtime.lock.json` `cuaDriver`, `remoteDesktop`, `codex`, `claude`, `grok`, and `mistral` omit `win32-arm64`; `scripts/verify-windows-package.ts:138` asserts PE machine `0x8664` (`x64`).
- **Build configuration & scripts:** `electron-builder.yml`, `electron.vite.config.ts`, `build/installer.nsh`, `electron-builder.windows-signing.yml` (upstream Azure Trusted Signing profile), `package.json` (`dist:win`, `dist:win:portable`, `package:win`, `verify:package:win`, `verify:update-artifacts`).
- **CI/CD workflows:** `.github/workflows/build-windows.yml` (created for Zohin-X / SPARK 2.0, supports `workflow_dispatch` and `v*` tags), `.github/workflows/release.yml` (`windows`), `.github/workflows/windows-installer-e2e.yml`.
- **Verification evidence:**
  - Built and verified locally (`SPARK-Setup-x64.exe`, `SPARK-Portable-x64.exe`, `verify:package:win --require-update-metadata`, `verify:update-artifacts windows`, silent NSIS install/launch/uninstall).
  - GitHub Actions run [`50971753760`](https://github.com/haanifaad/Spark2.0/actions/runs/50971753760) succeeded across all steps and published release [`v2.0.0`](https://github.com/haanifaad/Spark2.0/releases/tag/v2.0.0) with `SPARK-Setup-x64.exe` and `SPARK-Portable-x64.exe`.
- **Assessment:** **Windows x64 = Yes (A)**. **Windows ARM64 = No (C / F)**.

---

### 2. macOS Apple Silicon (`arm64`) / Intel (`x64`)

- **Source directory:** `src/main/`, `src/preload/`, `src/renderer/`, `src/backend/`, `build/macos/`, `build/icon-production.icns`, `build/entitlements.mac*.plist`.
- **Main entry point:** `src/main/start.ts` -> `out/main/start.js` (`src/main/index.ts`).
- **Languages & frameworks:** TypeScript, Electron `45.8.1`, SolidJS `2.0.3`, `electron-vite` `6.0.0`, `electron-builder` `26.18.0` (`dmg`, `zip`).
- **Native source / runtime availability:** Complete `darwin-arm64` and `darwin-x64` runtime entries in `scripts/prepare-voice.ts:31-40` and `native-runtime.lock.json` (`cuaDriver`, `remoteDesktop`, `codex`, `claude`, `grok`, `bun`, `mistral`), plus `build/macos/Assets.car`, `build/macos/tray/`, and `build/macos/host-updates/` plists.
- **Build configuration & scripts:** `electron-builder.yml:90-137`, `package.json` (`package`, `verify:package`, `dist:mac`, `dist:release`), `scripts/verify-macos-package.ts`.
- **CI/CD workflows:** `.github/workflows/release.yml` (`macos` job matrix: `macos-15` `arm64`, `macos-15-intel` `x64`).
- **External dependencies / blockers:**
  - Cannot be compiled/packaged on a Windows host (`electron-builder --mac` requires macOS / GitHub Actions `macos-*` runners).
  - Signed + notarized DMG/ZIP distribution requires Zohin-X Apple Developer ID certificates (`CSC_LINK`, `APPLE_ID`, etc.) and updating upstream `ElectronTeamID: ZTRDTUL87R` (`electron-builder.yml:122`) and `scripts/host-manager-macos.ts:16`. Unsigned builds (`--config.mac.identity=null --config.mac.notarize=false`) require no Apple secrets.
- **Verification evidence:** Validated build scripts and workflow matrix in `package.json` and `.github/workflows/release.yml`; **not built or executed in this Windows session**.
- **Assessment:** **Yes via macOS host or GitHub Actions macOS runners (A)**; signed store/Gatekeeper notarization requires Zohin-X Apple certificates (**E**).

---

### 3. Linux x64 / ARM64

- **Source directory:** `src/main/`, `src/preload/`, `src/renderer/`, `src/backend/`, `build/linux/openbot.apparmor`, `nix/package.nix`, `docker/`.
- **Main entry point:** `src/main/start.ts` -> `out/main/start.js`.
- **Languages & frameworks:** TypeScript, Electron `45.8.1`, SolidJS `2.0.3`, `electron-builder` AppImage (`toolsets.appimage: "1.0.3"`), Nix (`flake.nix`, `nix/package.nix`), Ubuntu Docker image.
- **Native source / runtime availability:**
  - **x64:** Voice runtime (`sherpa-onnx-linux-x64`), `cua-driver` `linux-x64`, and `remote-desktop-runtime-linux-x64.tar.gz` all present in `prepare-voice.ts` and `native-runtime.lock.json`.
  - **ARM64:** Voice runtime (`sherpa-onnx-linux-arm64`) and `cua-driver` `linux-arm64` are pinned, **but `remoteDesktop.releaseArtifacts` in `native-runtime.lock.json` (`linux-arm64` missing) lacks Remote Desktop runtime** (`package.json:805, 813` intentionally skips `prepare:remote-desktop-runtime` for `linux:arm64`).
- **Build configuration & scripts:** `electron-builder.yml:154-177`, `package.json` (`package:linux`, `package:linux:arm64`, `verify:package:linux`, `dist:linux`, `dist:linux:arm64`), `scripts/verify-linux-package.ts`.
- **CI/CD workflows:** `.github/workflows/release.yml` (`linux` job matrix: `ubuntu-24.04` `x64`, `ubuntu-24.04-arm` `arm64`).
- **Verification evidence:** Config and workflow inspected; **not built or executed in this Windows session**.
- **Assessment:** **Linux x64 = Yes via Linux host/runner (A)**. **Linux ARM64 = Partial (C)** (builds AppImage without Remote Desktop runtime).

---

### 4. Android

- **Source directory:** `apps/mobile/src/`, `apps/mobile/modules/*/android/`, `apps/mobile/plugins/with-android-*.js`, `apps/mobile/assets/`.
- **Main entry point:** `apps/mobile/index.ts` -> `expo-router/entry`.
- **Languages & frameworks:** TypeScript, React Native `0.88.2`, React `19.3.0`, Expo `~58.1.2` (`expo-router`, `expo-updates`, `react-native-reanimated`, `react-native-webrtc`, Skia), Kotlin (`apps/mobile/modules/*/android/`).
- **Native source / generation:** Custom Kotlin modules (`android-notifications`, `app-icon`, `app-lock`, `browser-keys`, `car-play`/Android Auto `OpenBotCarAppService.kt`, `composer-paste`, `content-capture`, `quick-actions`, `remote-viewer-proxy`, `share-files`, `speech`, `theme-snapshot`, `watch`) are all in repo. `apps/mobile/android/` is excluded in `apps/mobile/.gitignore:33` and generated via `expo prebuild --platform android`.
- **Build configuration & scripts:** `apps/mobile/app.json` (`package: "com.zohinx.spark.mobile"`), `apps/mobile/app.config.js`, `apps/mobile/google-services.json`, `apps/mobile/eas.json`, `apps/mobile/package.json` (`android`, `android:build:local`, `android:release:play`).
- **CI/CD workflows:** `.github/workflows/release-android.yml` (`ubuntu-24.04`, EAS local/Gradle + Fastlane Play upload), `.github/workflows/release-android-apk.yml`, `.github/workflows/publish-android-apk.yml`.
- **External dependencies:** Android SDK + JDK (or EAS), upload keystore, Google Play service account (`release-android` secrets), and Zohin-X Firebase `google-services.json` + FCM server credentials for push notifications.
- **Verification evidence:** Inspected config, plugins, Kotlin modules, and CI workflow; **APK/AAB build not run**.
- **Assessment:** **Yes with `expo prebuild` + Android SDK/EAS (B)**; Play Store & FCM push require Zohin-X Firebase/Play credentials (**E**).

---

### 5. iOS

- **Source directory:** `apps/mobile/src/`, `apps/mobile/modules/*/ios/`, `apps/mobile/targets/`, `apps/mobile/plugins/`.
- **Main entry point:** `apps/mobile/index.ts` -> `expo-router/entry`.
- **Languages & frameworks:** TypeScript, React Native `0.88.2`, Expo `~58.1.2`, Swift (`*.swift` + `.podspec` + `@bacons/apple-targets`).
- **Native source / generation:** Complete Swift native modules (`app-icon`, `app-lock`, `background-refresh`, `browser-keys`, `car-play`, `composer-paste`, `health`, `push-keys`, `quick-actions`, `remote-viewer-proxy`, `share-extension`, `share-files`, `shortcuts`, `speech`, `storefront`, `theme-snapshot`, `watch`) plus `apps/mobile/targets/` extensions (`notification-service`, `share-extension`, `shortcuts`, `widget-intents`). `apps/mobile/ios/` is gitignored (`apps/mobile/.gitignore:32`) and generated via `expo prebuild --platform ios`.
- **Build configuration & scripts:** `apps/mobile/app.json` (`bundleIdentifier: "com.zohinx.spark.mobile"`, `appleTeamId: "8A47NKRZSJ"`), `apps/mobile/eas.json`, `apps/mobile/package.json` (`ios`, `ios:build:local`, `ios:release:testflight`).
- **CI/CD workflows:** `.github/workflows/release-ios.yml` (`xcode-27`), `.github/workflows/mobile-ota.yml`.
- **External dependencies:** **Cannot build on Windows/Linux.** Requires macOS + Xcode (`xcode-27` / macOS runner), `EXPO_TOKEN`, App Store Connect API keys (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY`), Zohin-X Apple Developer Team ID & APNs `.p8` key (currently `8A47NKRZSJ` / `run.openbot.mobile` in `wrangler.jsonc:78-79`), and updated `associatedDomains` (`applinks:openbot.run`).
- **Verification evidence:** Inspected source, podspecs, and `release-ios.yml`; **not built**.
- **Assessment:** **Partial — requires macOS + Xcode + Apple Developer certificates (B + E)**.

---

### 6. iPadOS

- **Source directory:** Shared with iOS in `apps/mobile/src/` and `apps/mobile/modules/*/ios/`.
- **Main entry point:** `apps/mobile/index.ts`.
- **Build configuration:** Enabled in `apps/mobile/app.json:14` (`"supportsTablet": true`) and compiled as the universal iPad/iPhone binary in `release-ios.yml` (no separate `apps/ipados` target or `.xcodeproj`).
- **External dependencies:** Same as iOS (macOS + Xcode + Apple Developer account/certs).
- **Assessment:** **Partial — built identically via the universal iOS target (B + E)**.

---

### 7. watchOS

- **Source directory:** `apps/mobile/targets/watch/` (25 `.swift` files including `OpenBotWatchApp.swift`, `WatchCrypto.swift`, `WatchSession.swift`, `WatchDirect.swift`, `WatchKeychain.swift`), `apps/mobile/targets/watch-complication/` (6 `.swift` files including `OpenBotComplication.swift`, `ComplicationData.swift`), and phone bridge `apps/mobile/modules/watch/ios/` (`WatchModule.swift`, `WatchLink.swift`, `OpenBotWatch.podspec`).
- **Main entry point:** `apps/mobile/targets/watch/OpenBotWatchApp.swift` (`deploymentTarget: "10.0"`, `watchkitapp`).
- **Native source / generation:** Complete SwiftUI watchOS source & WidgetKit complication source exist; integrated into the generated Xcode workspace via `@bacons/apple-targets` (`apps/mobile/targets/*/expo-target.config.js`) during `expo prebuild --platform ios`.
- **External dependencies:** Requires **macOS + Xcode** + Apple Developer Watch App Group (`group.com.zohinx.spark.mobile`) and keychain entitlements (`com.zohinx.spark.mobile.watch`).
- **Assessment:** **Partial — complete Swift source present, requires macOS + Xcode + Apple signing inside iOS build (B + E)**.

---

### 8. Wear OS

- **Source directory:** `apps/mobile/wear/` (`build.gradle`, `AndroidManifest.xml`, `proguard-rules.pro`, 48 Kotlin files under `apps/mobile/wear/src/main/java/run/openbot/mobile/wear/` including `WearApplication.kt`, `MainActivity.kt`, `OpenBotComplicationService.kt`, `OpenBotTileService.kt`), plus phone-side Kotlin bridge `apps/mobile/modules/watch/android/` (`WatchModule.kt`, `WatchListenerService.kt`, `WatchLink.kt`).
- **Main entry point:** `apps/mobile/wear/src/main/java/run/openbot/mobile/wear/WearApplication.kt` and `MainActivity.kt`.
- **Native source / generation:** Full Kotlin + Jetpack Compose Wear OS implementation is committed in `apps/mobile/wear/`, wired into the generated Android Gradle build via `apps/mobile/plugins/with-wear-app.js` during `expo prebuild --platform android`.
- **Build configuration & scripts:** `apps/mobile/eas.json:35-42` (`wear-production` profile running `gradleCommand: ":wear:bundleRelease"`), `.github/workflows/release-android.yml:24-27` (`wear` input).
- **External dependencies:** Android SDK + JDK (via `expo prebuild` + Gradle or EAS) and Google Play Wear OS form-factor track for Play distribution.
- **Verification evidence:** Source, Gradle config, Expo config plugin, EAS profile, and workflow verified on disk; **not built**.
- **Assessment:** **Yes via `expo prebuild` + Gradle `:wear:bundleRelease` (B)**; Play Store release needs Play Console Wear OS track (**E**).

---

### 9. Web Application

- **Source directory:** `apps/web/` (authenticated `/app` client shell), `apps/landing/` (marketing site), `apps/status/` (public status UI), `apps/auth-api/` (account/billing/SSG & Worker host), `src/renderer/src/features/web-client/`.
- **Main entry point:** `apps/web/app.html` & `apps/web/main.tsx` (imports `@spark/renderer-web` via `apps/auth-api/renderer-preview-alias.ts`).
- **Languages & frameworks:** TypeScript, SolidJS `2.0.3`, Vite, Tailwind CSS, TanStack Solid Router/Start (`apps/auth-api`), Cloudflare Workers Static Assets (`wrangler.jsonc`).
- **Build configuration & scripts:** `apps/web/vite.config.ts`, `apps/web/wrangler.jsonc`, `apps/auth-api/package.json` (`build:web`, `build:landing`, `build:account`), `apps/status/package.json` (`build`), `package.json` (`status:build`).
- **External dependencies:** Hosted deployment expects Cloudflare Workers routes (`openbot.run/app*`), Cloudflare Zone IDs, and the Account Auth API (`apps/auth-api`) + Signal (`remote/api`) for login & remote host connections.
- **Assessment:** **Yes for building static assets (A); hosted deployment requires Zohin-X Cloudflare domain/Worker setup (E)**.

---

### 10. Browser Extension

- **Source directory:** `apps/browser-extension/src/` (`background.ts`, side panel, offscreen, X content script), `apps/browser-extension/*.html`, `apps/browser-extension/public/icons/` (SPARK icons already generated).
- **Main entry point:** `apps/browser-extension/src/background.ts`, `sidepanel.html`, `offscreen.html`.
- **Languages & frameworks:** TypeScript, SolidJS `2.0.3`, Tailwind CSS, Vite, Chrome Manifest V3 (`generateBundle` in `apps/browser-extension/vite.config.ts`).
- **Build configuration & scripts:** `apps/browser-extension/vite.config.ts`, `apps/browser-extension/package.json` (`build`, `typecheck`), `package.json` (`typecheck:extension`, `dev:extension`).
- **CI/CD workflows:** `.github/workflows/release-extension.yml` (builds `.zip` artifact on `ubuntu-24.04` and optionally uploads to Chrome Web Store).
- **External dependencies:** Manifest & Vite config still point to `https://api.openbot.run` / `https://openbot.run` (`vite.config.ts:8-10`), `manifest.name` is `"OpenBot"` (`vite.config.ts:35`), and Chrome Web Store submission requires Zohin-X CWS extension ID (`BROWSER_EXTENSION_IDS`) and publish secrets.
- **Assessment:** **Yes — local unpacked/zipped MV3 build complete (A)**; CWS publication & production origin re-pointing required (**E**).

---

### 11. Slack Integration

- **Directory audit:** `apps/slack-app/` is **D (configuration manifests only)** — `apps/slack-app/README.md:6` explicitly states: *"No code runs here: each directory holds only the manifest."*
- **Actual runtime source (`A`):**
  - Host messaging engine: `src/backend/messaging/slack/` (`slack-driver.ts`, `slack-events-transport.ts`, `slack-events.ts`, `slack-orchestrator.ts`, `slack-render.ts`, `slack-web-api.ts`, `slack-connect.ts`).
  - Contracts: `packages/contracts/src/slack-app.ts`.
  - OAuth & routing: `apps/auth-api/` + `remote/api/` (`/v1/slack/events`).
- **External dependencies (`E`):** Slack App credentials (`SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET`), Slack Developer app (`A0C5H5C95NH` upstream), public Signal `/v1/slack/events` HTTPS endpoint, and Auth API Worker.
- **Assessment:** **Not an independent installable binary**; complete server/desktop integration code exists (**A/D/E**) but requires Signal, Auth API, and Slack App registration.

---

### 12. Discord Integration

- **Directory audit:** `apps/discord-app/` is **D (docs/configuration guide only)** — `apps/discord-app/README.md:6`: *"No code runs here: this file lists the settings of the app in the Discord Developer Portal."*
- **Actual runtime source (`A`):**
  - Host messaging engine: `src/backend/messaging/discord/` (`discord-connect.ts`, `discord-driver.ts`, `discord-events.ts`, `discord-orchestrator.ts`, `discord-transport.ts`).
  - Contracts: `packages/contracts/src/discord-app.ts`.
  - Discord Gateway & REST: `remote/api/src/` (`@discordjs/ws`, `@discordjs/rest`) + `apps/auth-api/` OAuth callback.
- **External dependencies (`E`):** Discord Developer Application (`DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`), Signal (`remote/api`) holding the Gateway connection, and Auth API Worker.
- **Assessment:** **Not an independent installable binary**; complete integration code exists (**A/D/E**) but requires Signal, Auth API, and Discord Bot credentials.

---

### 13. Telegram Integration

- **Directory audit:** `apps/telegram-app/` is **D (BotFather documentation only)** — `apps/telegram-app/README.md:6`: *"No code runs here: this file lists the settings of the bot in @BotFather."*
- **Actual runtime source (`A`):**
  - Host messaging engine: `src/backend/messaging/telegram/` (`telegram-chats.ts`, `telegram-connect.ts`, `telegram-driver.ts`, `telegram-orchestrator.ts`, `telegram-render.ts`, `telegram-transport.ts`, `telegram-updates.ts`).
  - Relay & Bot API webhook: `remote/api/src/telegram.ts` + `apps/auth-api/`.
- **External dependencies (`E`):** Telegram Bot token from `@BotFather` (`TELEGRAM_BOT_TOKENS`, `TELEGRAM_BOT_ID`, `TELEGRAM_BOT_USERNAME`), `TELEGRAM_WEBHOOK_SECRET`, public HTTPS `TELEGRAM_WEBHOOK_ORIGIN` on Signal, and Auth API Worker.
- **Assessment:** **Not an independent installable binary**; complete integration code exists (**A/D/E**) but requires Signal, Auth API, and `@BotFather` credentials.

---

### 14. Obsidian Integration

- **Source directory:** `apps/obsidian-plugin/src/` (`main.ts`, `account.ts`, `note.ts`, `server-panel.ts`, `sign-in.ts`, `controls.ts`, `text.ts`), `apps/obsidian-plugin/adapters/`.
- **Main entry point:** `apps/obsidian-plugin/src/main.ts` (`OpenBotPlugin`).
- **Languages & frameworks:** TypeScript, Obsidian Plugin API (`obsidian` `1.14.4`), `esbuild` `0.28.2`, `fflate`.
- **Build configuration & scripts:** `apps/obsidian-plugin/build.ts`, `apps/obsidian-plugin/manifest.json` (`id: "openbot"`, `name: "SPARK"`, `version: "1.0.4"`), `apps/obsidian-plugin/package.json` (`build`, `typecheck`), `.github/workflows/ci.yml` (`typecheck:obsidian`).
- **External dependencies:** None for building (`main.js`, `manifest.json`, `styles.css`, and release `.zip` build standalone via `bun run --cwd apps/obsidian-plugin build`); runtime account pairing uses the SPARK Auth/Signal backend.
- **Assessment:** **Yes (A)** — complete source and zero-signing self-contained build script.

---

### 15. Backend / Self-Hosted Server

- **Source directory:**
  - **Self-hosted host runtime / CLI / Docker / Nix:** `src/main/`, `src/backend/`, `resources/hosting/`, `docker/Dockerfile`, `docker/compose.yaml`, `docker/instances/`, `docker/umbrel/openbot/`, `nix/package.nix`, `install-server.sh` (in `resources/` or hosting scripts).
  - **Remote Signal WebRTC & Team Relay server:** `remote/api/src/index.ts`, `remote/compose.yaml`, `remote/compose.dev.yaml`, `remote/scripts/`.
- **Main entry points:** `src/main/start.ts` (`OPENBOT_SERVER=1` / `/opt/OpenBot/app/resources/hosting/openbot-container`) and `remote/api/src/index.ts` (Bun + Elysia WebSocket/HTTP server).
- **Build configuration & workflows:** `docker/Dockerfile` builds from Linux `AppImage`; `.github/workflows/release.yml` (`docker` job for `linux/amd64` and `linux/arm64`), `package.json` (`remote:up`, `remote:check`, `typecheck:remote`).
- **Assessment:** **Yes (A)** — complete self-hostable backend & relay source code.

---

### 16. Cloud Infrastructure

- **Source directory:** `apps/auth-api/` (Account Auth, Billing, Credits, Email relay, Cloudflare D1 migrations `migrations*/`, `scripts/deploy-auth-api.ts`), `apps/site-router/` (`*.openbot.site/*` R2 static site server), `apps/mobile-updates/` (`updates.openbot.run` OTA R2 server), `apps/landing/`, `apps/web/`, `apps/status/`.
- **Build configuration:** Per-app `wrangler.jsonc` files, `package.json` (`api:build:check`, `api:deploy`, `sites:deploy`, `updates:deploy`).
- **External infrastructure & missing secrets (`E`):**
  - Hardcodes upstream Cloudflare `zone_id` (`bac5e044ba951c390229f0e93673ebd3`), upstream D1/R2 resource bindings (`openbot-auth`, `openbot-billing`, `openbot-apps`, `openbot-hosts`, `openbot-signin`, `openbot-sites`, `openbot-mobile-updates`), `*.openbot.run` / `*.openbot.site` domains, AWS SES SNS topic ARN (`arn:aws:sns:us-east-1:578432323258:openbot-ses-events`), Cloudflare Access team domain, Apple Team ID (`8A47NKRZSJ`), and GitHub App ID.
  - `apps/auth-api/.env.production` and `remote/.env.production` are `dotenvx`-encrypted files; the private decryption key `.env.keys` is not (and should not be) committed in the repository.
- **Assessment:** **Partial (A + E)** — full Worker source and schema migrations are present, but live cloud deployment requires Zohin-X to provision its own Cloudflare D1/R2/DNS/SES/Stripe/OAuth resources and secrets.

---

## 3. Build Verification Status

| Target | Verification Observed | Outcome |
|---|---|---|
| **Windows x64** (`dist:win`, `dist:win:portable`, `verify:package:win`, `verify:update-artifacts windows`, `build-windows.yml`) | Executed locally and on GitHub Actions `windows-2025` run [`50971753760`](https://github.com/haanifaad/Spark2.0/actions/runs/50971753760) | **Verified Pass** (published at [`v2.0.0`](https://github.com/haanifaad/Spark2.0/releases/tag/v2.0.0)) |
| **Desktop TypeChecks (`typecheck:brand`, `typecheck:contracts`, `typecheck:node`, `typecheck:renderer`, `typecheck:storybook`)** | Executed locally and in GitHub Actions `50971753760` | **Verified Pass** |
| **macOS / Linux / Android / iOS / Web / Extension / Obsidian / Docker** | Configs, `package.json` scripts, and `.github/workflows/*.yml` inspected | **Not built or executed** during this Windows session |

---

## 4. Final Assessment

> **Can SPARK 2.0 be independently developed and distributed for every listed platform using the current repository?**

**Partial — No single platform build host can build all 16, and several platforms require external platform credentials, Apple hardware, or missing ARM64 native runtimes:**

- **Yes (Complete source & independently buildable/distributable):**
  - **Windows x64** (already built, tested, and released at `v2.0.0`)
  - **Linux x64** (via Linux host / `ubuntu-24.04` GitHub Actions runner)
  - **Obsidian integration** (`apps/obsidian-plugin` standalone bundle)
  - **Web application** (`apps/web`, `apps/landing`, `apps/status` static bundles; hosted routing requires Cloudflare setup)
  - **Browser extension** (`apps/browser-extension` MV3 package; CWS store & API origin update needed for public release)
  - **Backend / self-hosted server** (`remote/api` + Linux Docker/AppImage host)
- **Yes with platform SDK / `expo prebuild` (and store keys for store distribution):**
  - **Android** (full JS + Kotlin modules; `expo prebuild` + Android SDK/Gradle or EAS)
  - **Wear OS** (full Kotlin/Compose `:wear` module; `expo prebuild` + Gradle `:wear:bundleRelease`)
- **Partial (macOS/Xcode hardware, Apple Developer signing, or missing ARM64 runtime required):**
  - **macOS (`arm64` / `x64`)**: Complete source; builds unsigned on macOS, requires Apple Developer ID + Zohin-X `ElectronTeamID` (`electron-builder.yml:122`) for notarized distribution.
  - **Linux ARM64**: AppImage builds, but `native-runtime.lock.json` omits `linux-arm64` Remote Desktop runtime.
  - **iOS / iPadOS / watchOS**: Complete Expo + Swift module/extension/WatchKit source, **but requires macOS + Xcode** to run `expo prebuild` & compile, plus Zohin-X Apple Developer certificates & provisioning profiles.
  - **Cloud infrastructure (`apps/auth-api`, `apps/site-router`, `apps/mobile-updates`)**: Complete Worker & migration source, but coupled to upstream domains, D1/R2 IDs, and absent `.env.keys`.
- **Not independently buildable as standalone apps / Not present:**
  - **Slack / Discord / Telegram integrations**: Full runtime integration code exists in `src/backend/messaging/`, `apps/auth-api/`, and `remote/api/`, while `apps/*-app/` are manifest/doc directories only (`D`); they require Signal + Auth API + platform bot tokens/OAuth apps (**E**).
  - **Windows ARM64**: **No (F)** — no `electron-builder.yml` target and no `win32-arm64` voice, CUA, remote-desktop, or provider native runtimes exist in the repository.
