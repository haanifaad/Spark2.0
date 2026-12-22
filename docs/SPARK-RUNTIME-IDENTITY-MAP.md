# SPARK 2.0 — Runtime Identity Map & Dependency Analysis

> **Purpose:** Technical reference mapping every critical legacy OpenBot runtime identifier to its exact source location, cross-component dependents, external exposure, storage/DB coupling, and breakage surface.  
> **Companion Documents:** [SPARK-BRANDING-AUDIT.md](SPARK-BRANDING-AUDIT.md) | [SPARK-MIGRATION-PLAN.md](SPARK-MIGRATION-PLAN.md)

---

## 1. Cross-Component Runtime Dependency Topology

```mermaid
flowchart LR
  Desktop["Desktop Electron App<br/>(src/main, backend, preload, renderer)"]
  Contracts["@spark/contracts<br/>(packages/contracts/src)"]
  AuthAPI["Control Plane Worker<br/>(apps/auth-api Cloudflare D1 + R2 + DO)"]
  Signal["Signal & TURN Cluster<br/>(remote/api + coturn + acme)"]
  Mobile["Mobile App & Wearables<br/>(apps/mobile iOS/Android/Watch/Wear)"]
  Ext["Browser Extension & Obsidian<br/>(apps/browser-extension, apps/obsidian-plugin)"]
  SiteRouter["Site Router & Mobile OTA<br/>(apps/site-router, apps/mobile-updates)"]

  Desktop <-->|"window.openbot, IPC, openbot-app://"| Desktop
  Desktop -->|"openbot.db + ~/OpenBot + userData(OpenBot)"| Desktop
  Desktop <-->|"X-OpenBot-*, __Host-openbot-*, oba1.*"| AuthAPI
  Desktop <-->|"WebRTC + JWT(aud:openbot-remote) + OpenBot-Capabilities"| Signal
  AuthAPI -->|"APNS_TOPIC(run.openbot.mobile), D1/R2 bindings"| Mobile
  AuthAPI <-->|"OpenBot-Signature, openbot-signal-*"| Signal
  Mobile <-->|"spark:// & openbot:, SecureStore(openbot.*)"| Desktop
  Ext <-->|"externally_connectable, openbot.client-browser.*"| AuthAPI
  AuthAPI -->|"SITES / UPDATES R2"| SiteRouter
```

---

## 2. Detailed Dependency Map by Subsystem

### 2.1 Electron Main, OS Identity & Auto-Update Lifecycle

| Identity | Location | Purpose | Dependent Components | External Exposure | DB Migration? | Backcompat Needed? | Breaks Existing Installs If Changed? |
|---|---|---|---|---|---|---|---|
| `app.setName("OpenBot")` | `src/main/index.ts:363` | Controls Electron `app.getPath("userData")` (`%APPDATA%\OpenBot`, `~/Library/Application Support/OpenBot`, `~/.config/OpenBot`) | `DefaultServer`, `MaintenanceService`, `NewerDatabaseRecovery`, `application-services.ts` (`openbot-error-reports-v1.json`, `openbot-host-*.json`, `remote-desktop-runtime`), NSIS `build/installer.nsh:63, 78, 120` | Local filesystem OS convention | File/dir move | **Yes** — read/migrate from legacy `OpenBot` `userData` on first launch | **Yes** — without auto-migration, users lose `openbot.db`, auth state, avatars, and local server identity |
| `~/OpenBot` workspace root | `src/backend/agent-store.ts:228`; `src/main/application-services.ts:5293`; `src/main/local-servers/default-server.ts:160` | Root directory containing `Agents/`, legacy `Bots/`, `Shared/`, `Downloads/`, `Servers/` | `AgentStore`, `DefaultServer`, agent sandboxing (`workspace-paths`), NSIS `build/installer.nsh:77, 118` | User-visible home folder | Path move or config anchor | **Yes** — keep using existing `~/OpenBot` if present on disk, or use `~/SPARK` for fresh installs | **Yes** — agents lose workspaces/attachments unless migrated or fallback-detected |
| `OpenBot/provider-runtimes` | `src/main/provider-runtime-manager.ts:160` | Shared cache of downloaded CLI runtimes (Codex, Claude, Grok, OpenCode) under `appData` | `ProviderRuntimeManager`, `DefaultServer` | Local AppData cache | No | Optional (fallback check or clean re-download) | **Low–Medium** (forces runtime re-download) |
| `WINDOWS_APP_USER_MODEL_ID` (`app.openbot.desktop` / `.dev`) | `src/main/index.ts:369` | Windows taskbar grouping & desktop notification identity | `desktop-notifications.ts`, Windows Start Menu / NSIS shortcut | Windows Shell / Registry | No | N/A | **Medium** — currently **mismatched** with `electron-builder.yml` `appId: com.zohinx.spark.desktop` |
| `PACKAGED_BUNDLE_IDENTIFIER` (`app.openbot.desktop`) | `src/main/application-services.ts:744` | Packaged macOS bundle ID lookup | macOS host management / bundle checks | macOS OS | No | N/A | **Medium** — **mismatched** with `com.zohinx.spark.desktop` |
| `SHIPIT_JOB_LABEL` (`app.openbot.desktop.ShipIt`) | `src/main/update-install-guard.ts:8, 16, 127` | Reads `~/Library/Caches/<label>/ShipIt_stderr.log` and queries `launchctl list` to prevent launching mid-update | `src/main/index.ts:402`, `src/main/update-service.ts:344, 897` | macOS Squirrel/ShipIt | No | Only for upgrades from legacy `app.openbot.desktop` | **High** if `appId` changed without updating `SHIPIT_JOB_LABEL` to match `CFBundleIdentifier` |
| LaunchAgents (`app.openbot.desktop.relaunch.plist`, `app.openbot.host-manager.plist`) | `build/macos/host-updates/*.plist`; `src/main/` | macOS background host manager & relaunch jobs | Desktop macOS host daemon & updater | macOS LaunchAgents | No | Unload old `app.openbot.*` agents during upgrade | **High** on macOS host setups |
| Linux Desktop & Autostart (`openbot.desktop` vs `spark.desktop`) | `src/main/login-item.ts:26` vs `src/main/linux-desktop-entry.ts:14–22`; `nix/package.nix:54–58` | XDG autostart `.config/autostart/*.desktop` & `.local/share/applications/*.desktop` | Linux desktop integration & Nix package | Linux XDG | No | Remove old `openbot.desktop` autostart when toggling/updating | **Medium** — currently **split** between `spark.desktop` and `openbot.desktop` |
| Linux AppArmor (`profile openbot`, `/opt/OpenBot/OpenBot*.AppImage`) | `build/linux/openbot.apparmor:4`; `electron-builder.yml:159` | Unconfined Electron user-namespace sandbox policy on Ubuntu 24.04 | Linux AppImage packaging (`scripts/hosting/`, AppImage startup) | Linux Kernel AppArmor | No | Support both binary globs (`SPARK*` and `OpenBot*`) | **High** on Ubuntu 24.04+ if AppImage filename starts with `SPARK-` |
| NSIS Script (`build/installer.nsh`) | `build/installer.nsh:55–57, 63–126` | Registers `Software\Classes\openbot` protocol & guards `%APPDATA%\OpenBot`, `%USERPROFILE%\OpenBot` during install/uninstall | Windows NSIS installer/updater | Windows Registry | No | **Critical** — must keep guarding `OpenBot` data folders alongside `SPARK` folders | **Critical** — removing legacy guard on update could cause uninstaller data loss |
| Auto-Updater Publisher & Signing | `electron-builder.yml:21–24` (`haanifaad/Spark2.0`); `electron-builder.windows-signing.yml:8–11` (`SYNTHETIFY LABS...`); `src/main/update-service.ts` | GitHub release polling (`latest.yml`/`latest-mac.yml`) and Authenticode signature verification | Auto-updater across Win/Mac/Linux | GitHub Releases API & OS codesign | No | New publisher cannot cross-upgrade upstream-signed binaries without manual install | **Critical** — Windows `verifyWindowsUpdateSignature` rejects updates signed by a different publisher cert |

---

### 2.2 Local SQLite Database (`openbot.db`) & File Formats

| Identity | Location | Purpose | Dependent Components | DB Migration? | Breaks Existing Installs? |
|---|---|---|---|---|---|
| `openbot.db` (+ `-wal`, `-shm`, `-journal`) | `src/main/local-servers/default-server.ts:75, 136–139, 198`; `src/main/start-recovery-release.ts:14`; `src/main/released-schema-versions.ts:3`; `src/backend/openbot-database.ts` | Core local SQLite database (`openbot-database-schema.ts` migrations) | Every local agent, thread, message, routine, memory, backup/snapshot, host transfer | No internal SQL schema change needed; **file rename** needs fallback + atomic rename (`openbot.db` -> `spark.db` with WAL checkpoint!) | **CRITICAL** — renaming without checkpointing & migrating `-wal`/`-shm` or accepting `openbot.db` causes data loss or corruption |
| Legacy schema/state keys (`bots.json`, `Bots/`, legacy migration table) | `src/backend/agent-store.ts:154, 233`; `src/backend/migrations/` | Upgrade path from earliest OpenBot database versions | First-run/upgrade migrations in `AgentStore` and SQLite migrations | **Preserve** | **High** if removed while migrating pre-existing DBs |
| Workflow export file (`openbot.workflow`, `openbot-workflow.json`) | `packages/contracts/src/ipc-workflow-file.ts:23, 25` | Portable exported workflow JSON envelope format | Workflow export/import UI & backend | No | **Medium** — users' saved `.openbot-workflow.json` files must still import even if `.spark-workflow.json` becomes default |

---

### 2.3 IPC, Preload Bridge & Electron Custom Schemes

| Identity | Location | Purpose | Dependents | External Exposure | Breakage Risk & Strategy |
|---|---|---|---|---|---|
| `window.openbot` (`OpenBotDesktopApi`) | `src/preload/index.ts:134, 928, 2097`; `packages/contracts/src/ipc-desktop-apis.ts:82` | Preload-to-renderer typed IPC bridge (967 call sites) | Entire `src/renderer/` SolidJS UI, E2E harnesses, `mock-openbot.ts` | Internal to Electron BrowserWindow | **High refactor blast radius** (~967 call sites); safe if done in single atomic PR (`window.spark`) with optional temporary alias `window.openbot` for tests |
| Internal IPC channel strings (`servers:openbot-mcp:manage`, `openbot-credits-changed`, `openbot/open-file`, `openbot/notifications/*`) | `packages/contracts/src/ipc-endpoints.ts:2439`, `ipc-agent-events.ts:125`, `chat-visual.ts:17–24` | Main <-> Preload <-> Renderer and Remote WebSocket IPC envelopes | Desktop, Remote Web Client (`apps/web`), Mobile (`apps/mobile`), Contracts decoders | **Partial (`ipc-agent-events` crosses Team WebRTC/WebSocket boundary!)** | **Medium–High:** Remote clients on older versions reject unknown event `type: "spark-credits-changed"` unless negotiated or kept |
| Privileged Electron Schemes (`openbot-app://`, `openbot-attachment://`, `openbot-visual://`, `openbot-avatar://`, `openbot-video://`, `openbot-server-logo://` + `-remote-*` variants) | `src/main/index.ts:480–519`; `src/main/session-configuration.ts:161–337`; `src/main/remote-server-urls.ts`; `src/renderer/src/features/conversation/` | CSP-isolated local asset serving & remote host media proxying | Renderer `<img src>`, `<video>`, PDF/visual viewers, team-protocol image refs (`IMAGE_URL_PREFIX = "openbot-avatar://channel/"` in `channel-picture-v1.ts:11`) | **Internal URLs stored in DB / cached HTML / remote protocol** | **High:** Historical DB rows or HTML visual artifacts may contain `openbot-attachment://` or `openbot-avatar://` URLs; register **both** `spark-*://` and `openbot-*://` protocol handlers during transition! |
| External Deep Links (`spark://` vs `openbot://`) | `src/main/deep-link-router.ts:18, 56`; `packages/contracts/src/email-links.ts:59`, `invite-links.ts`, `marketplace-links.ts:66`, `plugin-links.ts:29`, `mobile-connect.ts:1` | Launch desktop/mobile from OAuth callbacks, Slack/Discord grants, invites, NEAR signatures | `auth-api` OAuth redirects, `mobile` QR connect, Windows/macOS/Linux OS scheme handlers | **Yes (External Web -> Native App)** | **HIGH — Currently broken mismatch:** Slack/Discord/NEAR deep links in `deep-link-router.ts:56` and `mobile-connect.ts:1` still expect `openbot:`, while OS manifests register `spark://`! Support accepting both `spark:` and `openbot:` on parse, and emit `spark:` everywhere |

---

### 2.4 Control Plane (`apps/auth-api`), Signal (`remote/api`), & Wire Protocols

| Identity | Location | Purpose | Cross-Component Dependents | External? | Migration Risk |
|---|---|---|---|---|---|
| Service Domains (`openbot.run`, `api.openbot.run`, `signal*.openbot.run`, `hooks.openbot.run`, `turn*.openbot.run`, `analytics.openbot.run`, `updates.openbot.run`, `*.openbot.site`) | `apps/auth-api/wrangler.jsonc`, `apps/site-router/wrangler.jsonc`, `apps/mobile-updates/wrangler.jsonc`, `apps/web/wrangler.jsonc`, `apps/browser-extension/vite.config.ts`, `remote/.env.*`, `packages/contracts/src/*`, `packages/telemetry/src/transport.ts:29` | Origin URLs for REST auth, hosted servers, Signal WebSocket, TURN ICE, published user sites, OTA bundles, telemetry | **Every client & server component** | **Yes (DNS/TLS/OAuth callbacks/CSP)** | **CRITICAL:** Moving domains requires DNS provisioning, TLS certs, GitHub/Google/Microsoft/Slack/Discord OAuth redirect updates, AASA/AssetLinks updates, and new client releases (or `OPENBOT_AUTH_API_URL` overrides) |
| Cloudflare D1 Databases (`openbot-auth`, `openbot-billing`, `openbot-apps`, `openbot-hosts`, `openbot-signin`) & R2 (`openbot-avatars`, `openbot-skills`, `openbot-sites`, `openbot-mobile-updates`) | `apps/auth-api/wrangler.jsonc:150–196`, `apps/site-router/wrangler.jsonc`, `apps/mobile-updates/wrangler.jsonc` | Multi-database Cloudflare storage | Workers (`auth-api`, `site-router`, `mobile-updates`), Drizzle/Wrangler migrations | Cloud Infra | **CRITICAL:** Wrangler bindings (`DB`, `HOST_DB`, `SITES`, etc.) are already generic; **only** `database_name` / `bucket_name` carry `openbot-*`. Provisioning new SPARK D1/R2 resources requires data copy/cutover (zero code breakage if Wrangler bindings stay generic!) |
| Session Cookies (`__Host-openbot-web`, `__Host-openbot-company`) | `apps/auth-api/src/server/browser-api.ts:62, 65` | Strict host-locked HTTP-only session cookies | Web portal, `auth-api`, E2E suites | **Yes (Browser)** | **HIGH:** Renaming immediately invalidates signed-in browser sessions unless server checks both `__Host-spark-*` and `__Host-openbot-*` during a deprecation window |
| Access Token (`oba1.` & `openbot/auth-access-token/v1`) | `apps/auth-api/src/server/access-tokens.ts:5, 11`; `packages/logging/src/index.ts:23` | Short-lived bearer tokens + logger secret redaction regex | `auth-api`, Desktop, Mobile, Extension, Obsidian, `@spark/logging` | **Yes** | **HIGH:** Changing HMAC key label invalidates live tokens; preserve dual key-label verification & update logging regex to redact both `oba1.` and `spa1.` |
| HTTP Wire Headers (54 `X-OpenBot-*` / `OpenBot-*` headers) | `packages/contracts/src/` (`account-bookmark.ts`, `credit-media.ts`, `hosted-sites.ts`, `hosted-servers.ts`, `server-setup.ts`, `team-protocol/`, `signal-protocol/`), `apps/site-router/`, `remote/api/`, `src/main/` | Replay/bookmark fencing, Signal forwarding/handoff, protocol capability negotiation, media/site auth | Desktop <-> AuthAPI <-> Signal <-> SiteRouter <-> Mobile | **Yes (Over-the-wire)** | **HIGH:** Any version skew between Desktop/Mobile and `auth-api`/`remote/api` breaks requests if headers change cleanly in one deploy without dual-header reading on servers |
| JWT Audiences & `REMOTE_TICKET_KEY_ID` (`openbot-remote`, `openbot-watch`, `openbot-*-route`, `openbot-remote-resume`, `openbot-remote-1`) | `packages/contracts/src/signal-protocol/*.ts`; `remote/api/src/tokens.ts:72`; `apps/auth-api/wrangler.jsonc:60` | Cryptographic token scope enforcement between Control Plane, Signal relays, Watch, and Desktop Host | `auth-api`, `remote/api`, Desktop Host, Mobile, Watch | **Yes (JWT `aud` & JWKS `kid`)** | **CRITICAL:** Rejects tokens across old/new versions unless `remote/api` and hosts accept `[SPARK_AUD, LEGACY_OPENBOT_AUD]` during rollout |
| Cryptographic HKDF / HMAC Domain Strings (`openbot-hosted-claim-key:v1`, `openbot-signal-state-v1.`, etc.) | `apps/auth-api/src/server/*.ts`, `remote/api/src/*.ts`, `packages/contracts/src/*grant*.ts` | Key derivation and tamper-evident signatures on persisted journals, claims, and encrypted caches | `auth-api`, `remote/api`, hosted servers, Desktop | Persisted / Wire | **CRITICAL — Do NOT rename in place** for active keys/journals without key versioning, as old persisted signatures/ciphertexts become unverifiable |
| Enterprise DNS TXT Verification (`_openbot`, `openbot-domain-verification=`) | `apps/auth-api/src/server/company-sign-in.ts:28–29` | Enterprise SSO domain ownership check | Company sign-in customers | **Yes (Customer DNS)** | **HIGH:** Accept both `_spark`/`spark-domain-verification=` and legacy `_openbot` |
| Team Protocol Capabilities (`openbot-mcp-v1`, `openbot-credits-events-v1`) | `packages/contracts/src/team-protocol/openbot-mcp-v1.ts:9`, `openbot-credits-events-v1.ts:3` | Optional WebRTC/WebSocket capability negotiation | Desktop Host <-> Mobile <-> Web Clients | **Yes** | **HIGH:** Keep supporting legacy capability strings alongside any new names when peers handshake |

---

### 2.5 Mobile (`apps/mobile`), Browser Extension & Obsidian Plugin

| Identity | Location | Purpose | Coupling & Risk Analysis |
|---|---|---|---|
| Expo Config (`slug: "openbot"`, `owner: "openbot"`, `projectId`, `associatedDomains: ["applinks:openbot.run"]`, `updates.url`) | `apps/mobile/app.json:4, 15, 410, 413, 418` | EAS build identity, Universal Links, Expo OTA updates | **HIGH:** Needs Zohin-X Expo project, Zohin-X Apple Team (`appleTeamId` currently `8A47NKRZSJ`), and domain update (`applinks:<spark-domain>`) |
| `APNS_TOPIC` (`run.openbot.mobile`) vs Mobile Bundle (`com.zohinx.spark.mobile`) | `apps/auth-api/wrangler.jsonc:79`; `apps/mobile/app.json:12` | iOS push notification topic header | **BROKEN MISMATCH** — Must match `com.zohinx.spark.mobile` for Zohin-X builds |
| Mobile SecureStore Keychain Services (`"openbot.after-first-unlock"`, `"openbot.app-lock"`) | `apps/mobile/src/shared/lib/locked-keychain.ts:4`; `apps/mobile/src/features/app-lock/model/app-lock-storage.ts:14` | Persisted mobile login session, host trust keys, PIN lock | **CRITICAL:** Changing breaks existing iOS/Android logins/locks unless reading legacy service first and migrating to `spark.*` |
| Native Android/Wear Package Paths & Res (`run.openbot.*`, `ic_openbot_eyes.xml`, `openbot_wear_keep.xml`) | `apps/mobile/modules/*/android/...`, `apps/mobile/wear/...` | Expo modules + Wear OS companion app | **Medium** (internal Kotlin/Java namespaces + ProGuard keep rules; note `WatchKeychain.kt:1` package mismatch already needs alignment) |
| Native iOS Modules & Podspecs (`OpenBotBrowserKeys`, `OpenBotCarPlaySceneDelegate`, `OpenBotHeadlessReact`, `OpenBotShareKeychainGroup`, `OpenBot*.podspec`) | `apps/mobile/modules/*/ios/`, `apps/mobile/plugins/with-car-play.js`, `with-share-target.js` | CocoaPods targets, CarPlay SceneDelegate, Share Extension keychain info key | **Low–Medium** (requires coordinated `Info.plist` + Swift + TS edits & `pod install`) |
| Android Firebase (`google-services.json`: `project_id: "openbot-a3328"`) | `apps/mobile/google-services.json:4` | Android FCM push notifications | **External Infra** — Must be replaced by Zohin-X's Firebase project matching `com.zohinx.spark.mobile` |
| Browser Extension (`CHROME_EXTENSION_URL`, `BROWSER_EXTENSION_IDS`, storage keys, `openbot-browser-*`) | `apps/browser-extension/vite.config.ts`, `client-browser-messages.ts`, `apps/auth-api/wrangler.jsonc:49`, `packages/contracts/src/browser-extension.ts:1` | Chrome side-panel companion & browser takeover | Publishing under Zohin-X creates a new Chrome extension ID (`BROWSER_EXTENSION_IDS`); storage keys require read-old/write-new migration |
| Obsidian Plugin (`id: "openbot"`, `authorUrl: "https://openbot.run"`) | `apps/obsidian-plugin/manifest.json:2, 8`; `src/account.ts:129` | Obsidian vault sidebar plugin | Changing `manifest.json` `"id"` alters `.obsidian/plugins/<id>` install folder & `data.json` settings path |
