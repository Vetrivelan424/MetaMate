# MetaMate — verification evidence

No tests have been run against the team's repository by the author of this pack. Append actual results only. A mock test is not a live verification. Include sanitized evidence, never credentials or private data.

| Evidence ID | Task ID | UTC date | Owner | Commit | Command or manual steps | Expected | Actual | Status | Evidence path / notes |
|---|---|---|---|---|---|---|---|---|---|
| F01-20261210-01 | F01 | 2026-12-10 | D2 | `6e8053d` | `npx.cmd --yes pnpm@10.12.4 install`; frozen install; `pnpm lint`; `pnpm typecheck`; `pnpm test`; `pnpm build` | Dependencies resolve from the pinned lockfile and baseline checks execute successfully | Install and frozen install passed using pnpm 10.12.4. Lint, typecheck, test, and build exited 0. Vitest found no test files and build found no app packages, as expected before F02/F04/F05. Initial sandbox-only install attempts failed with `ENOTCACHED`; approved registry access succeeded. pnpm reported esbuild's install script ignored, but the Vitest runtime passed. | PASS | Root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, shared TypeScript/ESLint configs, `.env.example`, `.gitignore` |
| F02-20261210-01 | F02 | 2026-12-10 | D2 | pending F02 checkpoint | `pnpm lint`; `pnpm typecheck`; `pnpm test`; `pnpm build`; frozen install; import built `dist/index.js` and parse `live` | Shared Zod schemas and lifecycle tests pass; built exports load at runtime | All four root commands exited 0. Vitest: 1 file, 8 tests passed. Frozen install passed and built runtime export parsed successfully. Initial lint found deprecated Zod 3-style methods and a type-style violation; implementation was corrected to Zod 4 APIs before the passing run. No app modules exist yet, so cross-app consumption remains a requirement for their scaffold tasks rather than evidence claimed by F02. | PASS | `packages/shared`, `docs/ARCHITECTURE.md`, `docs/API-CONTRACT.md`, `docs/SOCKET-EVENTS.md` |

Status: PASS, FAIL, SKIPPED, BLOCKED, OPERATOR_ASSISTED (describe exact assistance). A skipped or blocked test does not justify a checked task.

## Live demo rehearsal log
| Run | Date | Commit | Login | Voice | Live screen | Verified navigation | Same-room expert | Resume/cleanup | Analytics | Result/limitations |
|---|---|---|---|---|---|---|---|---|---|---|
