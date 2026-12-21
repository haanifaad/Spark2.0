# Plan 026: Local Encrypted Backup, Sync & Multi-Device Restore

> **State**: TODO
> **Priority**: P2 | **Size**: L | **Dependencies**: None

## Goal

Build on existing data export and history transfer code to provide scheduled, end-to-end encrypted backups (local folder, S3/R2, or WebDAV) and a one-click restore/migration wizard for moving SPARK safely between machines.

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Local diagnostics & JSON export | `src/main/maintenance-service.ts` (writes `openbot-data.json`) | Noted in `plans/README.md`: nothing currently reads/restores the export. |
| Agent history transfer | `src/backend/agent-history-transfer.ts` | Per-agent transfer only; no full-app encrypted snapshot or scheduler. |
| SQLite database & migrations | `src/backend/database/`, `src/backend/migrations/` | Needs consistent online backup (`VACUUM INTO` or SQLite backup API) and schema version verification on restore. |

## Scope

### Included
- **Consistent Encrypted Archive Format (`.sparkbackup`)**:
  - Snapshot SQLite database safely while the app is running (no torn writes).
  - Include agent configs, memories, workflows, routines, settings, and optional attachments/workspace metadata.
  - Encrypt client-side with **AEAD** (e.g., AES-256-GCM or XChaCha20-Poly1305) using a key derived from a user passphrase (scrypt/Argon2id) or generated recovery key stored in OS keychain.
  - Signed/authenticated manifest header containing app version, schema version, timestamp, checksums, and included scopes.
- **Backup Destinations**:
  - **Local folder** (e.g., external drive, iCloud/OneDrive/Syncthing folder).
  - **S3 / Cloudflare R2** (endpoint, bucket, prefix, access keys stored in OS keychain).
  - **WebDAV** (Nextcloud, Synology, self-hosted).
- **Scheduler & Retention**:
  - Manual "Back up now" + scheduled daily/weekly backups when the app is running (with missed-run catch-up on launch).
  - Configurable retention policy (e.g., keep last N daily, M weekly snapshots).
- **One-Click Restore & Migration Wizard**:
  - Pre-flight check: verify passphrase/decryption, checksums, disk space, and migration compatibility before modifying live data.
  - Preview summary of agents, threads, memories, and workflows inside the archive.
  - Atomic swap with an automatic safety backup of the current database before restoring.
  - Mode options: *Full restore* (new machine migration) or *Selective merge* (import specific agents/workflows).

### Non-goals
- Real-time multi-writer CRDT database sync across active desktop instances (keep backups snapshot-based to avoid SQLite conflict corruption).
- Storing unencrypted user secrets in remote buckets.

## Design

1. **Archive & Crypto Layer (`src/backend/backup/`)**
   - `backup-archive.ts`: online SQLite snapshot + attachment bundling + manifest generation (using existing `fflate` for compression and `@noble/hashes` / Node `crypto` for KDF + AEAD).
   - `backup-restore.ts`: streaming decryption, integrity verification, schema migration dry-run on a temp copy, then atomic swap.
   - Zero plaintext temp files left behind on success or failure (clean up in `finally`).

2. **Destination Adapters (`src/backend/backup/destinations/`)**
   - Common interface: `put(id, stream)`, `list()`, `get(id)`, `delete(id)`, `testConnection()`.
   - Implementations: `local-fs.ts`, `s3-compatible.ts`, `webdav.ts`.

3. **Scheduler (`src/main/backup-scheduler.ts`)**
   - Persists schedule, last run time, last error, and retention config in preferences store; credentials live strictly in OS keychain/safeStorage.

4. **Settings & Migration UI (`src/renderer/src/features/settings/`)**
   - New **Backups & Sync** settings section with destination setup, connection test, schedule picker, backup history list, and **Restore from Backup…** wizard.
   - Also link from onboarding so new installs can restore an existing `.sparkbackup` immediately.

## Verification Plan

- Round-trip tests: backup → encrypt → decrypt → restore → verify row counts, integrity check (`PRAGMA integrity_check`), and decrypted content match.
- Security tests: wrong passphrase fails cleanly without leaking partial files; tampered archive fails AEAD tag check.
- Migration test: restore an older schema backup onto current app version and confirm migrations run cleanly on temp copy before swap.
- Destination adapter tests with mocked local/HTTP/S3 responses and timeout/retry handling.
