# SPARK Projects — Sidebar Ownership Test Report

> Run date: 2027-01-02 · Repo: `C:\Users\Haani\Documents\Spark 2.0\Spark`

## Verification Matrix

| Check | Status | Details |
|---|---|---|
| `src/backend/projects/project-store.test.ts` | PASS | **7/7** passed (`1634ms`), incl. `project_agents` ownership, multi-root inheritance, out-of-root rejection, move without duplicates, archive/restore, delete cascade, and idempotent migration `0099` |
| `src/backend/projects/project-platform.test.ts` | PASS | **4/4** passed (`442ms`) |
| `src/backend/projects/boss-bot.test.ts` | PASS | **14/14** passed (`252ms`) |
| `src/backend/projects/boss-bot-recovery.test.ts` | PASS | **4/4** passed (`1732ms`) |
| `src/main/ipc/project-handlers-remote.test.ts` | PASS | **1/1** passed (`15ms`) |
| `typecheck:contracts` | PASS | `CONTRACTS_EXIT=0` |
| `tsc --noEmit -p tsconfig.node.json` | PASS | `NODE_EXIT=0` |
| `tsc --noEmit -p tsconfig.web.json` | PASS | `WEB_EXIT=0` |
| `bun run build` (`electron-vite build`) | PASS | main `6.45s`, preload `133ms`, renderer `5.69s`, `BUILD_EXIT=0` |
| Live Electron click-through of new sidebar UI | NOT TESTED | Not launched interactively; restart SPARK and click `Downloads` → `+ Assign` → `Dowloads` to attach the existing unlinked bot |

## Notes
- Existing `Dowloads` bot in `%APPDATA%\SPARK\spark.db` has zero rows in `project_threads` or `boss_bot_members`, so migration `0099` intentionally does **not** guess ownership by display name. Use the new `+ Assign` button inside the expanded `Downloads` folder to move `Dowloads` into `Downloads` in one click (history and identity preserved).
