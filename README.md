<h1 align="center">
  <img src="apps/auth-api/public/spark-logo.png" alt="SPARK 2.0" width="280">
</h1>

<p align="center">
  <strong>SPARK 2.0 — An intelligent Personal AI Agent.</strong><br>
  Developed by <strong>Haani</strong> at <strong>Zohin-X</strong>. Built on the OpenBot open-source foundation.
</p>

<p align="center">
  <a href="https://github.com/haanifaad/Spark2.0/releases/latest"><strong>Download</strong></a>
  &nbsp; · &nbsp;
  <a href="#development-setup">Development setup</a>
  &nbsp; · &nbsp;
  <a href="docs/self-hosted-server.md#install-from-the-app">Self-host</a>
  &nbsp; · &nbsp;
  <a href="docs/ARCHITECTURE.md">Architecture</a>
</p>

[![SPARK shared channel workflow preview](apps/auth-api/public/openbot-demo.png)](apps/auth-api/public/openbot-demo.png)

<p align="center"><em>Shared channel workspace preview (uses existing repository preview asset; SPARK-specific visual branding updates are tracked in Roadmap).</em></p>

> [!WARNING]
> Agents run with `danger-full-access` and `approvalPolicy: never`. They can read and modify files,
> run commands, use the network, and control the embedded browser without per-action confirmations
> after explicit first-launch consent.
> Run only agents and tasks you trust, keep backups, and review [Security and Privacy](#security-and-privacy) before use.

---

## SPARK 2.0 — Project Introduction

**SPARK 2.0** is a local-first **Personal AI Agent** application Suite developed by **Haani** under **Zohin-X**, derived from the OpenBot codebase created by Synthetify Labs sp. z o.o. It unifies multiple coding and reasoning agent runtimes into a persistent desktop, web, and mobile workspace where workspaces, chat history, attachments, workflows, and browser sessions remain on the user's machine.

---

## Official Branding

| Field | Official Identity |
|---|---|
| **Developer / Owner** | Haani |
| **Product Name** | SPARK |
| **Project Version** | SPARK 2.0 |
| **Company / Organization** | Zohin-X |
| **Product Category** | Personal AI Agent |
| **Upstream Foundation** | OpenBot (Synthetify Labs sp. z o.o.) |

> **Asset & Domain Note:** Primary SPARK 2.0 logos and desktop/web/extension icons (`apps/auth-api/public/spark-logo.png`, `packages/brand/src/spark-logo.png`, `build/icon*.png`, `build/icon*.ico`, `apps/auth-api/public/icon-*.png`, `apps/browser-extension/public/icons/*.png`) have been updated. Legacy upstream preview/email/macOS bundle assets (`apps/auth-api/public/openbot-demo.png`, `apps/auth-api/public/openbot-social.png`, `apps/auth-api/public/email/logo-felt-*.png`, `build/icon-production.icns`) and several internal/legacy runtime identifiers (`openbot.db`, `window.openbot`, `OPENBOT_*_PATH`, `openbot.run`) remain in the codebase until full runtime rebranding is completed.

---

## Project Overview

SPARK coordinates local AI provider CLIs (such as Codex App Server, Claude Code, Grok CLI, OpenCode, Gemini/Antigravity, Cursor, Cline, Kimi Code, Devin, GitHub Copilot CLI, Mistral Vibe, and Hermes Agent) alongside custom OpenAI-compatible endpoints and custom ACP agents. Teams and personal devices can optionally connect to a host instance over encrypted WebRTC data channels or Signal relays coordinated by a lightweight Cloudflare Workers control plane (`apps/auth-api`) and self-hosted Signal/TURN stack (`remote/`).

---

## Vision and Objectives

- **Local-First Ownership:** Workspaces (`~/SPARK/Agents/<agent-id>`), SQLite history (`openbot.db`), file transfers, and embedded browser profiles stay on the user's hardware rather than in third-party multi-tenant SaaS databases.
- **Multi-Provider Independence:** Preserve one unified conversation and workflow model while switching providers per agent or turn.
- **Safe Recovery & Auditability:** Provide inspectable agent memory, workflow dry-runs, turn-level workspace diff/rollback, and client-encrypted backups.
- **Cross-Device Continuity:** Access host agents securely from desktop, browser (`/app`), iOS/Android mobile, watches, Obsidian, Chrome extension, Slack, Discord, and Telegram.

---

## Core Capabilities

### Implemented Core Platform Features
- **Prompt-Driven Agents & Multi-Provider Runtime:** Each agent maintains an isolated session, persistent workspace, model/reasoning settings, context compaction, and FIFO message queues with pause/resume/cancel/crash recovery.
- **Proactive Assistance & Follow-Ups:** Built-in proactivity checks deadlines and offers private follow-ups or draft replies (`Settings > Proactivity`), prioritizing urgent items across chats and shared channels.
- **Shared Channel Chats & Agent-to-Agent Messaging:** Task ownership, explicit delegation, reactions, managed transfers, and Stop/Resume/Reassign/Archive/Restore controls.
- **Persistent Embedded Browser & Multi-Platform Meeting Notes:** Sandboxed Electron `WebContentsView` per agent or named profile; agents can join Google Meet sessions (`/meet <url>`) and parse Microsoft Teams, Jitsi, and `@notes` meeting commands per [PRIVACY.md](PRIVACY.md#google-meet).
- **Screen Dive Visual Companion (`screen-dive/` -> `vendor/screen-dive/`):** Strictly user-only visual desktop companion kept separate from agent Computer Use (`cua-driver`) — never exposed to bots, agents, MCP, routines, or workflows. Accessible via the top-right Screen Dive button, `Settings > Providers` (`Bots` | `ScreenDive` tabs), and mobile remote control (`screen-dive-v1`, gated to authenticated `owner`/`admin` + `remoteControlAccess`). Runs over a private anonymous Node IPC bridge (`parentBridge.ts`, zero TCP/HTTP/WS ports) with `sandbox: true` windows, automatic PII/secret privacy redaction (OCR + BGRA bitmap masking), a sandboxed declarative plugin action runner (`pluginRunner.ts`), Interactive Coach/Tutor mode, multi-signal UI anchors (`uia_find` -> `ocr_screen` -> fallback coordinates), and security hardening (`safeUrl.ts`, `secretCodec.ts` `safeStorage` encryption with bridge redaction, `modelConfig.ts`, `securityHardening.test.mjs`). Native engine currently requires Windows (`win32`); non-Windows hosts report this explicitly. Its desktop panel (`ScreenDivePanel.tsx`) uses semantic `--spark-*` tokens inside the `styles.css` cascade, supports drag/resize/left-or-right dock/collapse-to-pill with persisted layout, smart auto-scroll (*Jump to latest*), inline confirmation guardrails before wiping history or escalating from `Observe` to `Control`/`Automate`, an auto-resizing composer with screenshot-attachment toggle and armed-mode chip, `MarkdownMessageText` replies with inline `mode`/`OCR`/model badges, micro-mimic animations guarded by `prefers-reduced-motion`, and priority/Escape coordination via `floating-surfaces.ts`. Studio is organized into 5 consolidated areas (with canonical provider/permission settings owned in `Settings → Providers → Screen Dive`), and Mobile (`apps/mobile`) consumes semantic `useCSSVariable` `--spark-*` theme tokens.
- **Ask About the Screen:** Global screenshot/region annotation overlay (`Option+Space` on macOS, `Alt+Q` on Windows/Linux; `Shift+` variants in dev) for fast capture or voice dictation to an agent.
- **Computer Use (`cua-driver`):** Optional desktop automation across macOS, Windows, and Linux through the bundled native driver, paired with accessibility-anchored Saved Steps recipes with strict safety refusals.
- **MCP Support & Remote Access:** Optional stdio/HTTPS [MCP server](docs/openbot-mcp.md) and [remote MCP OAuth access](docs/openbot-mcp-remote.md) for external clients and peer SPARK hosts.
- **Routines, Typed Workflows & Event Automations:** Scheduled tasks, Slack/Discord/GitHub/Telegram/email triggers, webhook ingress ([docs/automation.md](docs/automation.md), [docs/webhooks.md](docs/webhooks.md)), and SQLite-persisted isolated child-process Event Automations with 7-day deduplication and checkpoint resume/timeout support.
- **Ecosystem Clients & Channels:** SolidJS web workspace (`apps/web`), Expo mobile + Watch companion (`apps/mobile`), Obsidian sidebar plugin (`apps/obsidian-plugin`), Chrome browser extension (`apps/browser-extension`), plus Slack, Discord, Telegram, Email, and WhatsApp (`@spark/whatsapp`) integrations.
- **SPARK 2.0 Core Feature Suite (End-to-End Desktop, Team API `V10`, Preload & UI):**
  - *Global Command Palette (`020`):* Fuzzy matcher (`packages/ui/src/components/fuzzy-match.ts`), recent commands, prefix mode chips, and xterm shortcut integration inside `GlobalSearch.tsx`.
  - *Agent Memory Inspector & Scoped Thread Memory (`021`):* Recall provenance tracking (`0088`), budget meter UI, JSON/Markdown export/import (`TurnExtrasFooter.tsx`, `AgentMemoriesView.tsx`), plus isolated per-thread Markdown notes (`100` lines / `12 KB`), `0600` atomic writes with secret scrubbing, global archive rollover, and an undo journal.
  - *Workflow Dry-Run & Debugger (`022`):* Ephemeral side-effect-free simulation and trigger test harness (`WorkflowRunsDrawer.tsx`, `WorkflowCanvas.tsx`).
  - *Workspace Diff & Rollback (`023`):* Per-turn Git-aware (`GIT_INDEX_FILE`) & bounded Shadow snapshots (`0090`, `workspace-diff-v1`), raw-byte SHA-256 conflict detection, and per-file / whole-turn revert (`TurnExtrasFooter.tsx`).
  - *Voice Session, Streaming Chunker & Extra TTS (`024`):* Incremental `StreamingSentenceChunker` and interruptible barge-in `VoiceSessionController` alongside `sherpa-onnx`, ElevenLabs, Groq, xAI, Cartesia, Fish Audio, and local loopback Chatterbox TTS + light-model reply suggestions.
  - *Smart Inbox Triage (`025`):* Unified Desktop & Web Smart Inbox (`SmartInboxPage.tsx`, `smart-inbox-v1`) with `J`/`K`/`E`/`H` triage shortcuts across follow-ups, proactive offers, routine deliveries, and blocked runs.
  - *Encrypted Backups & Restore (`026`):* Streaming `.sparkbackup` chunked AES-256-GCM + `scrypt` archives over ZIP64 + `VACUUM INTO`, passphrase/S3 SigV4/WebDAV configuration, cold-start scheduler catch-up, schema dry-run, and atomic DB swap (`SettingsBackupSection.tsx`).
- **SPARK 2.0 Intelligence, Diagnostics & Team Resilience (`0091`–`0093`):**
  - *Workspace Guardrails & Action Audit (`0091`):* Per-agent guardrail profiles (`read-only`, `workspace-safe`, `full-power`) and redacted per-turn tool audit trails in `TurnExtrasFooter.tsx`.
  - *Smart Model & Cost Router + 429 Failover:* Tiered prompt classification (`fast`, `coding`, `deep-reasoning`), mid-run rate-limit failover telemetry, plus a fast Decision Router (`Cloudflare Workers AI`, `TypeSafe Jev`, `OpenRouter Decisions`, Custom Endpoints) for channel auto-routing.
  - *Local Knowledge Collections (`0092`):* SQLite FTS5 BM25 RAG collections with `openbot.search_knowledge` agent tool and `KnowledgeCollectionsPanel.tsx`.
  - *CRM Deal Kanban, Email AI Triage, `.sparkrecipe` & Swarm Presets:* Pipeline Kanban view (`CrmKanban.tsx`), automated email classification & CRM extraction (`EmailTriageToolbar`), portable `.sparkrecipe` bundles, and `SwarmBoardBar` team presets.
  - *Diagnostics (`Doctor` & `Sentinel`):* Non-destructive `PRAGMA quick_check` & config diagnostics (`doctor-runner.ts`), WAL-safe read-only `Sentinel` health scanner writing scrubbed `issues.jsonl` outside the data directory, and full-width native Settings UI controls under **Settings → App behavior → SPARK Controls** (`SparkControlPanels.tsx`, including Decision Router Cloudflare Account ID / Base URL / API key config, Event Automation **Simulate**, and Saved Recipe **Delete** actions).
  - *Resilience & Secret Integrations (`0093`):* SQLite-persisted Team Incidents coordinator (`retry_thread` caps and crash-storm muting wired into `AgentService`), Burst parallel fan-out & merge jobs, isolated child-process Script Skill Burgers (`ask.ai` / `ask.decide`), and a zero-SDK Bitwarden Secrets Manager (`bws://`) HKDF-SHA256 + random-IV Type-2 EncString client.
- **Projects & Boss Bot Orchestration (`0094`–`0096`):**
  - *Projects Workspace (`0094`–`0095`, `CreateProjectDialog.tsx`, `ProjectWorkspaceView.tsx`, `ProjectContextBar.tsx`):* Multi-folder workspaces (up to `32` folders selected via native OS File Explorer with per-folder `read-only` / `read-write` access, trust inspection, and exclusions), lifecycle stages (`planning`, `active`, `paused`, `maintenance`, `archived`), `local` / `worktree` execution modes, `LocalPermissionsPicker.tsx` (**Request Review**, **Auto**, **Turbo**, plus auto-reverting **Temporary Turbo** grants) and custom `Deny > Ask > Allow` rules (`path`, `command`, `url`, `mcp`), **X-Ray** codebase baseline reports, **Git Worktree** management & diff inspection, automated **Verify** command runner, **Tasks**, **Decisions**, **Review Comments**, **Timeline Replay**, zero-secret `.sparkproject` **Blueprints**, and **Voice Project Intent**.
  - *Boss Bot Master Orchestrator (`0096`, `BossBotService`, `BossBotDashboard.tsx`, `BossBotSidebarCard.tsx`):* Optional, Project-scoped singleton orchestrator (idempotently pre-created `1` per Project, non-deletable; normal bot-only workflows and direct bot execution without forced subagents remain fully intact). Sits in a 3-tier hierarchy (**Boss Bot** → user-created & Boss-created specialist bots across `coding`, `research`, `browser`, `computer-use`, `file-management`, and `general` → optional subagents) with:
    - **Separate Permissions & Non-Overridable Safety Matrix:** Independent `permissionPreset` inside the Project, plus a Secret Firewall (`access_secret_file` denied) and mandatory user approvals (`disable_user_bot`, `delete_project_file`, `merge_worktree`, `change_project_permissions`) that even Turbo (`full-power`) cannot bypass.
    - **Explicit Task State Machine & Independent Verification:** Validated transitions (`queued → assigned → running → review → completed`, plus `paused`, `failed`, `cancelled`, `retrying`) and an independent verification service (`boss-bot-verification.ts`) that inspects diffs, runs verification commands, and blocks marking unverified work (including Boss Bot's own work) as `completed`.
    - **Intelligence & Resource Controls:** Rule-based task decomposition & DAG planning, task negotiation (tools, capabilities, existing `read-write` folder access checks, capacity), dynamic agent specialization (reuses capable bots before creating duplicates), agent communication intelligence (conflicts, missing info, repetition loops, decision summaries), live supervision (`superviseTick`), failure recovery diagnosis, 6-signal project health scoring, execution history, `"Why?"` decision traces, isolated Project Memory, opt-in sanitized cross-project lessons (paths & secrets redacted), and per-Project resource defaults (`4` concurrent agents, `6` concurrent tasks, `2` subagents/bot, `30m` task timeout, `5m` stall detection, `1` auto retry, `4` parallel worktrees).
    - **Executive Controls & UI:** Pinned purple-glowing `Boss Bot ★ Master` sidebar card (visible only when a Project is active) and executive dashboard with `Pause Team` / `Resume Team`, `Supervise`, `Cancel Task`, inline approval cards (guarded against duplicate `resolveApproval` execution with surfaced side-effect errors), `try/catch` IPC error handling, and `View Project →` navigation.
- **Settings, Cross-Panel Reliability & Windows Hardening:** Full-width `@spark/ui` `SettingsSection` layout for **SPARK Controls** under **Settings → App behavior** (`SettingsGeneralTab.tsx`), solid-themed `<select>` dropdowns for Windows Chromium legibility (`var(--popover, var(--background))`), `role="alert"` error banners and busy/loading states across **SPARK Controls**, **Knowledge Collections** (`KnowledgeCollectionsPanel.tsx`), **CRM Kanban** (`CrmKanban.tsx`), **Smart Inbox** (`SmartInboxPage.tsx`), **Boss Bot Dashboard**, and **Turn Extras** (`TurnExtrasFooter.tsx` `auditsError`), plus Windows atomic SQLite restore `EBUSY` retry/fallback hardening.
- **Interactive Product Website (`Webpage/`):** Next.js 15 showcase featuring an interactive Capability Playground (`/capabilities`) and a client-side WebCrypto SHA-256 artifact verifier (`/download`).

### Tracked Roadmap Items
- Upstream open engineering items tracked in [plans/README.md](plans/README.md): centralized D1 host whitelist completion (`002`), full conversation branch client parity (`010`), migration/compatibility gates (`011`), pool server archiving (`012`), and full proactive assistance rollout (`019`).

---

## Architecture Overview

```text
Electron main (src/main)
├── local Codex App Server process over stdio JSONL
├── local CLI / ACP provider processes (Claude, Grok, OpenCode, Gemini, Cursor, etc.)
├── SQLite event log & read projections (openbot.db via node:sqlite)
├── typed IPC handlers + local Team API
└── sandboxed WebContentsView browser host
    ↕ context-isolated preload bridge (window.openbot)
SolidJS renderer (src/renderer) + shared UI (@spark/ui)

Remote / Account Plane
├── Cloudflare Workers (apps/auth-api): TanStack Start + Solid 2, D1 accounts, email codes, R2 avatars
└── Self-hosted Signal + coturn (remote/): WebRTC SDP/ICE relay & end-to-end encrypted Team relay
```

- `src/main`: Electron lifecycle, window security, local protocol, tray/shortcuts, voice worker supervision, backup scheduler, and IPC registration.
- `src/backend`: Provider adapters, persistence, SQLite migrations (`0008`–`0097`), message scheduling, transfers, browser host, smart inbox, workspace snapshots, encrypted backups, guardrails, FTS5 knowledge collections, diagnostics (`doctor`/`sentinel`), isolated event automations, team incidents, burst fan-out, decision routing, and **Projects & Boss Bot** (`src/backend/projects/`).
- `src/preload`: Context-isolated preload exposing only the typed `window.openbot` bridge (`IPC_ENDPOINTS`), verified by `bun run verify:preload`.
- `src/renderer/src/features/boss-bot/` & `src/renderer/src/features/projects/`: Project workspace and Boss Bot UI (`BossBotAvatar.tsx`, `BossBotSidebarCard.tsx`, `BossBotDashboard.tsx`).
- `src/renderer`: Desktop SolidJS interface.
- `apps/auth-api`, `apps/landing`, `apps/web`, `apps/mobile`, `apps/mobile-updates`, `apps/obsidian-plugin`, `apps/browser-extension`, `apps/site-router`, `apps/status`, `apps/discord-app`, `apps/slack-app`, `apps/telegram-app`: Ecosystem apps and integrations.
- `packages/*`: Shared contracts (`@spark/contracts`), brand tokens (`@spark/brand`), SolidJS UI (`@spark/ui`), i18n in 16 languages with RTL support (`@spark/i18n`), charts, logging, telemetry, team client, user errors, and WhatsApp integration (`@spark/whatsapp`).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for dependency rules, state ownership, and architecture notes.

---

## Repository Structure

| Directory | Purpose |
|---|---|
| `src/` | Core Electron main, backend, preload, and SolidJS renderer source code |
| `packages/` | Workspace packages (`brand`, `charts`, `contracts`, `i18n`, `logging`, `team-client`, `telemetry`, `ui`, `user-errors`, `whatsapp`) |
| `apps/` | First-party apps (Cloudflare Workers API, web client, landing site, Expo mobile/watch, Obsidian plugin, Chrome extension, status page, bot manifests) |
| `remote/` | Self-hosted Signal & coturn deployment (`remote/api`, Docker Compose, env templates) |
| `docs/` | Architecture docs, deployment guides, release runbooks, and troubleshooting |
| `plans/` | Engineering implementation plans (`001`–`026`) and [status tracker](plans/README.md) |
| `screen-dive/` | Canonical source for the user-only Screen Dive companion (built into gitignored `vendor/screen-dive/` with bundled Electron runtime via `bun run prepare:screen-dive`) |
| `scripts/` | Build, verification, E2E test suites, dev supervisor, runtime pinners, and release tooling |
| `marketplace/` | Plugin and agent catalog build/publish sources |
| `resources/` & `build/` | Managed agent skills, icons, installer assets, AppArmor profile, and third-party license notices |

---

## Technology Stack

Pinned versions from [package.json](package.json):

- **Runtime & Package Manager:** Bun (`1.4.2`, workspace & script runner), Node.js (`>=24.0.0`, `.nvmrc`)
- **Desktop Shell:** Electron + `electron-vite` + `electron-builder`
- **Frontend UI:** SolidJS (`2.0.3`), `@kobalte/core` (`2.0.0-alpha.0`), Tailwind CSS (`4.3.5`), Storybook
- **Language, Validation & Tooling:** TypeScript (`7.0.2`), Effect (`4.2.1`), Zod (`4.6.7`), Biome, Vitest (`4.1.12`), Knip
- **Persistence:** SQLite (`node:sqlite` + contiguous versioned migrations through v100)
- **Cloud & Realtime:** Cloudflare Workers / D1 / R2 (`wrangler` `4.152.0`), TanStack Start, WebRTC + coturn
- **Mobile & Local Voice:** Expo SDK 58 (`apps/mobile`), `sherpa-onnx` native speech/transcription worker host (`silero_vad_v5.onnx`, `parakeet-tdt-0.6b-v3`, `supertonic-3`)

---

## Installation

SPARK 2.1 Legacy (`v2.1.2`) verified builds are published on [GitHub Releases](https://github.com/haanifaad/Spark2.0/releases/tag/v2.1.2). See the [Release Matrix](docs/SPARK-RELEASE-MATRIX.md) for SHA-256 checksums and signing status, and the [Distribution Guide](docs/SPARK-DISTRIBUTION-GUIDE.md) for detailed instructions.

### Windows (x64)
1. Download [`SPARK-Setup-x64.exe`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Setup-x64.exe) (NSIS installer) or [`SPARK-Portable-x64.exe`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Portable-x64.exe) (portable).
2. Verify checksums against [`SHA256SUMS.txt`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SHA256SUMS.txt), then run the installer or portable executable.

### macOS 13+ (Apple Silicon & Intel — unsigned)
1. Download [`SPARK-macOS-arm64.dmg`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-macOS-arm64.dmg) (Apple silicon) or [`SPARK-macOS-x64.dmg`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-macOS-x64.dmg) (Intel). Also available as `.zip` archives.
2. Drag `SPARK.app` to Applications. Because these initial builds are unsigned, run `xattr -dr com.apple.quarantine /Applications/SPARK.app` if Gatekeeper blocks the first launch.

### Linux (x64 & ARM64 AppImage)
1. Download [`SPARK-Linux-x64.AppImage`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Linux-x64.AppImage) or [`SPARK-Linux-arm64.AppImage`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Linux-arm64.AppImage).
2. Make it executable (`chmod +x SPARK-Linux-*.AppImage`) and run it (`fusermount3` / `fuse3`; no `libfuse2` required).

### Mobile, Extensions, Web & Self-Hosted Docker
- **Android / Wear OS (testing, unsigned):** [`SPARK-Android-testing.apk`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Android-testing.apk), [`SPARK-Android-testing.aab`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Android-testing.aab), [`SPARK-WearOS-testing.apk`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-WearOS-testing.apk), [`SPARK-WearOS-testing.aab`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-WearOS-testing.aab)
- **Extensions:** [`SPARK-Chrome-Extension.zip`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Chrome-Extension.zip), [`SPARK-Obsidian-Plugin.zip`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Obsidian-Plugin.zip)
- **Web Deployment Bundles:** [`SPARK-Web-Bundle.tar.gz`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Web-Bundle.tar.gz), [`SPARK-Landing-Bundle.tar.gz`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Landing-Bundle.tar.gz), [`SPARK-Status-Bundle.tar.gz`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.2/SPARK-Status-Bundle.tar.gz)
- **Self-Hosted Docker (`linux/amd64`):** [`SPARK-Docker-linux-x64.tar.gz`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.1/SPARK-Docker-linux-x64.tar.gz) + [`SPARK-docker-compose.yaml`](https://github.com/haanifaad/Spark2.0/releases/download/v2.1.1/SPARK-docker-compose.yaml)

On Ubuntu 23.10+ and Debian 13, install the shipped AppArmor profile rather than passing `--no-sandbox`:

```bash
sudo install -m 0644 build/linux/openbot.apparmor /etc/apparmor.d/openbot
sudo systemctl reload apparmor
```

*(The AppImage also registers `~/.local/share/applications/openbot.desktop`, `~/.local/share/icons/hicolor/256x256/apps/openbot.png`, and the `spark://` URI handler.)*

#### Theme palette files
SPARK watches `<name>.json` theme palettes in the `themes` subfolder of its config directory (for example `~/.config/SPARK/themes/` on Linux) and applies changes live without a restart.

#### Linux server with no screen, Docker, and Nix
- **Systemd server:** See [docs/self-hosted-server.md](docs/self-hosted-server.md) for headless Linux setup (`scripts/install-server.sh` and `openbot` CLI management).
- **Docker:** See [docs/docker.md](docs/docker.md) (`ghcr.io/haanifaad/Spark2.0:latest` with `docker/seccomp.json`), [docs/aws-ecs.md](docs/aws-ecs.md), and [docs/umbrel.md](docs/umbrel.md).
- **Nix:** `flake.nix` provides `overlays.default` (`pkgs.openbot`, unfree predicate required; remote desktop runtime excluded on Linux Nix due to missing nixpkgs library).
- **Shared macOS hosts:** Optional `SPARK-Host-<VERSION>-arm64.pkg` tooling (`openbot-host`) is documented in [docs/multi-tenant-hosting.md](docs/multi-tenant-hosting.md).

---

## Configuration

### Provider CLIs & Overrides
SPARK downloads and pins managed provider runtimes from **Onboarding**, **Settings**, or the model picker, automatically checking upstream releases without altering system installs. Explicit `OPENBOT_*_PATH` environment variables override discovery when set:

- **Codex CLI** (`codex`), **Claude Code** (`claude`), **Grok CLI** (`grok`, `XAI_API_KEY`)
- **OpenCode** (`OPENBOT_OPENCODE_PATH`, Free / Go tiers)
- **Gemini / Antigravity CLI** (`OPENBOT_ANTIGRAVITY_PATH`, Google AI Pro/Ultra; see [docs/architecture/providers.md#gemini](docs/architecture/providers.md#gemini))
- **Cursor** (`OPENBOT_CURSOR_PATH`, `CURSOR_API_KEY`), **Cline** (`OPENBOT_CLINE_PATH`, `CLINE_API_KEY`)
- **Kimi Code** (`OPENBOT_KIMI_PATH`), **Devin** (`OPENBOT_DEVIN_PATH`), **GitHub Copilot CLI** (`OPENBOT_COPILOT_PATH`, `COPILOT_GITHUB_TOKEN` / `GH_TOKEN`)
- **Mistral Vibe** (`OPENBOT_MISTRAL_PATH`, `MISTRAL_API_KEY`), **Hermes Agent** (`hermes` via `$HERMES_HOME` / `~/.hermes`)

For Windows, install native CLIs so `codex`, `claude`, or `grok` resolve on PowerShell's `PATH` (Claude Code also requires Git for Windows). See [docs/provider-terms.md](docs/provider-terms.md) for provider terms and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) for reset/uninstall steps.

### Local Data and Network Boundaries
- `~/SPARK/Agents/<agent-id>` — persistent agent workspaces (migrated from legacy `~/SPARK/Bots` where present).
- `~/SPARK/Shared` & `~/SPARK/Shared/Transfers` — shared agent files and managed `.openbot-transfer.json` transfers.
- `~/SPARK/Downloads` — embedded browser downloads.
- `userData/openbot.db` — canonical SQLite event log and read projections.
- `~/Library/Application Support/SPARK/provider-runtimes` (macOS) / platform `userData` store — shared pinned provider CLIs.
- Vendor CLI homes (`~/.codex`, `~/.claude`, `~/.grok`, `~/.gemini`, `~/.cursor/openbot-confined`, `~/.cline`, `~/.kimi-code`, `~/.devin`, `~/.copilot`, `~/.vibe`, `~/.hermes`) remain owned by their respective CLIs.

---

## Getting Started

1. Launch SPARK and complete first-run consent and provider sign-in (`codex login`, `claude auth login`, or API key / OAuth for supported providers).
2. Create an agent via prompt-driven setup or select a starter workspace.
3. Optional add-ons:
   - **Obsidian Plugin** ([apps/obsidian-plugin/README.md](apps/obsidian-plugin/README.md)): chat in Obsidian's right sidebar and attach selected notes or text ([privacy details](PRIVACY.md#obsidian-plugin)).
   - **Grok Bot Agent Import** ([resources/agent-import/grok-bot/SKILL.md](resources/agent-import/grok-bot/SKILL.md)): import exported agent profiles via **Server settings → Import**.
   - **Local Skills:** Agents create reusable folders under the shared local skill library (`create_skill`, `list_local_skills`, `read_local_skill`, `revise_skill`, `install_local_skill`); see the built-in `openbot-skill-creator` guide.
   - **Chat Attachments:** Up to `100 MB` per file, `250 MB` per message, `10` files per message (including MP3, MOV, MP4, ZIP via `openbot.attach_files_to_response`, SVG as text, and arbitrary binary files on capable hosts).

---

## Development Setup

Prerequisites:
- [Bun](https://bun.sh/) `1.4.2` (`packageManager` in `package.json`)
- Node.js `24` (matching `.nvmrc`)
- At least one supported provider CLI (or offline test harness)

```bash
git clone https://github.com/haanifaad/Spark2.0.git
cd Spark
bun install --frozen-lockfile
bun run codex:doctor
bun run dev
```

Worktree setup: run `bun run dev:bootstrap` to copy files listed in `.worktreeinclude`, install dependencies, migrate the local API D1 database, and seed an isolated profile (`SPARK Dev wt-<hash>`).

### Commands

<a id="commands"></a>

| Command | Purpose |
|---|---|
| `bun run dev` | Start the local Auth API, Signal service, and Electron client with HMR on an isolated worktree profile (`--shared` for shared `SPARK Dev`, `--tunnel` for `cloudflared`, `--slack` for local Slack dev). |
| `bun run dev:api` | Start only the local TanStack Start Auth API + D1 (`127.0.0.1:3100`). |
| `bun run dev:seed` / `dev:reset` | Seed showcase data (`--dry-run` supported) or reset dev profiles safely. |
| `bun run dev:status` / `dev:stop` | Inspect or cleanly stop worktree dev processes without killing sibling checkouts. |
| `bun run dev:verify` | Print safe verification plan (`--run` executes non-mutating checks). |
| `bun run dev:test-client` | Launch a second isolated test client for multi-user Team API testing. |
| `bun run check` | Run Biome, TypeScript checks, offline tests, browser smoke test, and build. |
| `bun run typecheck` | Parallel TypeScript typecheck across all 15 workspace projects (`typecheck:node`, `typecheck:renderer`, `typecheck:contracts`, etc.). |
| `bun run test` / `test:backend` | Run Vitest desktop + API suites (`test:changed` for branch deltas). |
| `bun run knip:check` / `i18n:check` | Validate workspace exports/dependencies and 16-locale translation catalogs. |
| `bun run check:ui` / `check:assets` / `check:doc-links` | Enforce `@spark/ui` rules, product asset locations, and Markdown link/anchor validity. |
| `bun run types:ratchet` | Prevent new strict TypeScript option regressions against `tools/typescript/type-baseline.json`. |
| `bun run verify:preload` | Verify built sandboxed preload isolates Electron internals and exposes only `IPC_ENDPOINTS`. |
| `bun run build` / `preview` | Build Electron bundles (`electron-vite build` into `out/`) or preview packaged renderer against `SPARK Dev` (run `bun run dev` or `bun run dist:win` to update an installed desktop binary). |
| `bun run storybook` / `build-storybook` | Run or build shared UI Storybook (`@spark/ui`). |
| `bun run test:team-protocol-v10` / `test:browser` | Run offline Team API v10 and embedded-browser smoke verification suites. |
| `bun run cua-driver:doctor` / `prepare:cua-driver` | Inspect or fetch pinned Computer Use binaries verified against `native-runtime.lock.json`. |
| `bun run prepare:screen-dive` | Build canonical `screen-dive/` and bundle its Windows Electron runtime into gitignored `vendor/screen-dive/runtime/`. |
| `bun run package` / `package:win` / `package:linux` | Build unpacked local Electron bundles (`dist:*` for installers). |
| `bun run remote:up` / `remote:check` | Start or validate self-hosted Signal + coturn Compose stacks. |
| `bun run mobile:go` / `dev:mobile` | Run Expo Go or pair iOS simulator mobile builds. |
| `bun run status:build` / `status:smoke` | Build and smoke-test `apps/status`. |

See [docs/development-environment.md](docs/development-environment.md) and [docs/development-checks.md](docs/development-checks.md) for full developer tooling details.

---

## Documentation

| Area | Document |
|---|---|
| Architecture Overview | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Change Rules & Dependencies | [docs/architecture/structure.md](docs/architecture/structure.md), [docs/architecture/change-rules.md](docs/architecture/change-rules.md) |
| Agent & Provider Internals | [docs/architecture/agents.md](docs/architecture/agents.md), [docs/architecture/providers.md](docs/architecture/providers.md) |
| MCP & Integrations | [docs/openbot-mcp.md](docs/openbot-mcp.md), [docs/openbot-mcp-remote.md](docs/openbot-mcp-remote.md), [docs/architecture/integrations.md](docs/architecture/integrations.md) |
| Self-Hosting & Containers | [docs/self-hosting.md](docs/self-hosting.md), [docs/self-hosted-server.md](docs/self-hosted-server.md), [docs/docker.md](docs/docker.md), [docs/aws-ecs.md](docs/aws-ecs.md), [docs/umbrel.md](docs/umbrel.md) |
| Channels, Webhooks & Automation | [docs/automation.md](docs/automation.md), [docs/messaging.md](docs/messaging.md), [docs/webhooks.md](docs/webhooks.md) |
| Apps & Packages | [apps/auth-api/README.md](apps/auth-api/README.md), [apps/mobile/README.md](apps/mobile/README.md), [apps/obsidian-plugin/README.md](apps/obsidian-plugin/README.md), [packages/ui/README.md](packages/ui/README.md), [packages/whatsapp/README.md](packages/whatsapp/README.md), [remote/README.md](remote/README.md) |
| Operations & Guides | [docs/RELEASING.md](docs/RELEASING.md), [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md), [docs/i18n.md](docs/i18n.md), [docs/glossary.md](docs/glossary.md), [ANALYTICS.md](ANALYTICS.md) |
| Policies & Plans | [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md), [SUPPORT.md](SUPPORT.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [CHANGELOG.md](CHANGELOG.md), [plans/README.md](plans/README.md) |

---

## Security and Privacy

<a id="security"></a>

- **Execution Model:** Local agents run with full workspace/system access (`danger-full-access`, `approvalPolicy: never`) after user consent. Full local access is a product design choice rather than a sandbox; run only trusted code and workflows.
- **Boundary Enforcement:** Remote web pages run inside a sandboxed Electron `WebContentsView` without access to Node.js, `window.openbot`, or managed attachment files; preload scripts isolate IPC to typed `IPC_ENDPOINTS`; managed file transfers validate realpath containment; Team API connects over authenticated WebRTC / encrypted Signal relays while Cloudflare Workers see only account/session/routing metadata.
- **Provider Credentials:** Provider CLI logins stay in their own vendor stores (`~/.codex`, `~/.claude`, keychain) and known secret formats are redacted in logs, diagnostics, and exports.
- **Reporting Vulnerabilities:** Follow [SECURITY.md](SECURITY.md). Never disclose credentials, private files, or unredacted diagnostics in public issues.
- **Privacy Policy:** Full per-surface local and network data behavior is detailed in [PRIVACY.md](PRIVACY.md).

---

## Current Development Status

- **Package Version:** `2.1.0` (`package.json`), actively evolving as **SPARK 2.0** under Zohin-X.
- **Upstream Baseline & Migrations:** Schema migrations `0008`–`0096` implemented; compatibility and upgrade safety invariants enforced via `AGENTS.md`, `verify:preload` (`1296` bridged `window.openbot` methods matching `IPC_ENDPOINTS`), and Team API `V10` protocol checks.
- **Completed SPARK 2.0 Feature Suite (`plans/020`–`026` & `0091`–`0096`):** End-to-end Desktop, Team API `V10`, Preload, and UI support for Encrypted Backups & Restore (including Windows `EBUSY` retry/fallback hardening), Workflow Dry-Run, Memory Provenance & Export/Import, Smart Inbox, Workspace Diff & Rollback, Voice Session & Streaming Chunker, Guardrails & Audits, Model/Decision Routers, Local FTS5 RAG, `.sparkrecipe` Bundles, Swarm Presets, CRM Kanban, Email Triage, Doctor & Sentinel Diagnostics, Isolated Event Automations, Team Incidents, Burst Fan-Out, Saved Steps, Script Skill Burgers, Scoped Thread Memory, Zero-SDK Bitwarden Secrets (`bws://`), **Projects Workspace** (X-Ray, Worktrees, Verifier, Decisions, Replay, Blueprints, Policy Rules), and **Boss Bot** (idempotent Project-only singleton orchestrator, 3-tier bot hierarchy with optional subagents, rule-based planner, explicit task state machine, non-overridable safety matrix, negotiation with `read-write` folder checks, communication & recovery intelligence, live supervision, independent verification, project health, execution history, `"Why?"` decision inspector, guarded approval/pause/resume/cancel controls, opt-in sanitized cross-project lessons, and pinned `Boss Bot ★ Master` sidebar card + dashboard), alongside Screen Dive privacy redaction/coach/anchors & security hardening (`safeUrl.ts`, `secretCodec.ts`, `modelConfig.ts`, `securityHardening.test.mjs`), UI/UX polish (WCAG AA contrast & hairline border upgrades in `packages/brand`, lossless 9-partial split of `app-shell.css`, full-width **Settings → App behavior → SPARK Controls** native redesign, cross-panel `role="alert"` error handling & solid-themed Windows `<select>` dropdowns, Screen Dive panel guardrails/composer/markdown/spatial-manager updates, mobile theme-token parity, and consolidated Studio navigation), and the `Webpage/` Capability Playground & SHA-256 Verifier.
- **Known Gaps:** Secondary upstream preview/email/macOS `.icns` assets still await dedicated SPARK 2.0 updates, and production desktop/mobile signing secrets must be supplied in GitHub Actions to produce signed releases.

---

## Roadmap

Tracked in [plans/README.md](plans/README.md) and active branding tasks:

- Complete D1 host whitelist migration and retire legacy password paths (`plans/002`).
- Finish conversation branching (`plans/010`), pool server archival (`plans/012`), and full UI integration of proactive assistance (`plans/019`) plus Plans `023`–`026` settings panels.
- Replace remaining secondary upstream assets (`apps/auth-api/public/openbot-demo.png`, `apps/auth-api/public/openbot-social.png`, `apps/auth-api/public/email/logo-felt-*.png`, `build/icon-production.icns`) with SPARK 2.0 artwork and update internal runtime identifiers cleanly.

---

## Contributing

Contributions follow [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Pull requests should link relevant issues, scope changes cleanly, avoid unapproved feature rewrites, and verify affected tests and typechecks (`AGENTS.md`). Note that upstream repository governance and legacy [CLA.md](CLA.md) history remain documented for provenance.

---

## License

[![License](https://img.shields.io/badge/license-PolyForm_Noncommercial_1.0.0-blue.svg)](LICENSE)

Licensed under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**:
- **Required Upstream Notice:** Copyright 2026 Synthetify Labs spółka z ograniczoną odpowiedzialnością.
- **Commercial Licensing:** Commercial use of the underlying codebase requires a commercial license from the original copyright holder ([licenses@openbot.run](mailto:licenses@openbot.run)); versions up to `0.1.11` remain under Apache-2.0.
- **SPARK Derivative Attribution:** SPARK modifications and rebranding: Copyright 2026 Zohin-X (Developed by Haani).

See [LICENSE](LICENSE) and [NOTICE](NOTICE) for full license terms and third-party open-source notices.

---

## Credits and Acknowledgements

- **SPARK 2.0:** Developed by **Haani** under **Zohin-X**.
- **OpenBot Foundation:** Created and copyrighted by **Synthetify Labs sp. z o.o.**
- **Third-Party Software:** Includes open-source dependencies and assets acknowledged in [NOTICE](NOTICE) (including Blobatar, TinyLD, `solid-recharts`, Font Awesome Free icons, Docker/Moby seccomp profile portions, Baileys MIT patches, and `cua-driver` motion port).
- **Trademarks:** SPARK is an independent source-available project and is not affiliated with, endorsed by, or sponsored by OpenAI, Anthropic, Google, xAI, Mistral, Cursor, GitHub, or other integrated third-party model providers.
