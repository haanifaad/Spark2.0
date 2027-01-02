# Boss Bot — Approval & Security Model

## 1. Non-Overridable Safety Matrix (`boss-bot-policy.ts`)

Even in Turbo (`full-power`) mode, Boss Bot **cannot** bypass:
- `disable_user_bot` → always `approval_required`
- `delete_project_file` → always `approval_required`
- `merge_worktree` → always `approval_required`
- `change_project_permissions` → always `approval_required`
- `access_secret_file` (or any path matching `isSecretSensitivePath`) → always `denied`

## 2. Exact Approval Binding & Expiry (`0100-boss-bot-hardening.ts`)

Every approval row now stores:
- `expires_at` (default 30-minute TTL; overdue approvals transition to `execution_status = 'expired'` and are refused)
- `target_fingerprint` (SHA-256 hash of exact target state at proposal time)
- `consequences` (explicit human-readable impact description rendered on the Approval Card)
- `resolved_by` (`"local-user"` locally, or authenticated Team `member.name || member.email || member.id` remotely)
- `execution_status` (`pending` | `executed` | `execution_failed` | `expired` | `rejected` | `cancelled`)
- `execution_error` & `executed_at`

An approval whose target changed after request time is **rejected at execution time** and marked `execution_failed` — never leaving a failed approval looking cleanly executed.

## 3. File Deletion Hardening (`safeDeleteProjectFile`)

Fixes two critical vulnerabilities found in Phase 0:
1. **Symlink/junction containment:** Previously skipped realpath containment when `stats.isSymbolicLink()` was true. Now checks `lstatSync`, validates `realpathSync(dirname(candidate))` inside `realRoot`, **refuses symbolic links/junctions**, and validates `realpathSync(candidate)` inside `realRoot`.
2. **Directory deletion protection:** Refuses deleting directories under single-file `delete_project_file` approvals (`recursive: false`).
3. **Additional defenses:** Rejects empty/wildcard/`.`/`..` paths, Secret Firewall paths, project exclusions, project root itself, missing paths, and ambiguous raw chat text (requires explicit `payload.targetPath`). Re-verifies SHA-256 fingerprint (`resolvedPath`, `sizeBytes`, `mtimeMs`, content hash up to 2 MB) immediately before `rmSync`.

## 4. Worktree Merge & Permission Change Hardening

- **`merge_worktree`:** Captures `{ repo, wt, branch, repoHead, worktreeHead }` fingerprint via `computeWorktreeMergeBinding`. Re-verifies before executing `mergeProjectWorktree`, which refuses uncommitted changes in main or worktree and executes `git merge --abort` on conflicts.
- **`change_project_permissions`:** Captures `previousPreset` and verifies current preset has not drifted (`Stale permission approval` rejection). Records `previousPreset → newPreset` in audit trace and verifies DB persistence afterwards.

## 5. Prompt-Injection & Tool Validation Defenses

- All untrusted data is enclosed in `<UNTRUSTED_DATA>` with closing-tag neutralization.
- System rules prohibit treating data as instructions or self-approving actions.
- Only registered tools in `BOSS_BOT_TOOL_MAP` passing `validate()` can execute.
- `done` defaults to `true` unless the LLM explicitly requests follow-up (`done: false`), and any `approvalCreated` immediately halts the multi-step loop.
