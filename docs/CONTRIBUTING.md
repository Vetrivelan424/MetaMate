# MetaMate contribution workflow

The intended GitHub repository is private. No remote is configured in the current checkout, so repository visibility, branch protection, CI service execution and pushes are not verified locally.

## Branches and ownership

- `main`: stable integration baseline; no force-pushes.
- `develop`: integration staging when the team uses a separate integration branch.
- `dev1/extension-ai`: D1-owned extension/agent work.
- `dev2/backend-integration`: D2-owned API/shared/demo-product/root/CI work.
- `design/frontend`: FE-owned web/UI/extension-side-panel visual work.

Use the ownership table in `AGENTS.md`. Cross-owner contract changes require D2 review. Preserve uncommitted work, never erase another contributor's evidence, and resolve checklist/handover conflicts by retaining all verified results.

## Pull requests

1. Rebase or merge the current authorized integration branch without force-pushing shared branches.
2. Keep the change scoped to one task or coherent integration gate.
3. Update the task state in `docs/EXECUTION-PLAN.md`, append actual evidence to `docs/TEST-RESULTS.md`, and update the owner's `docs/HANDOVER.md` section.
4. Run `pnpm install --frozen-lockfile` followed by `pnpm run ci`.
5. Describe security boundaries, operator assistance, live-test gaps and environment variable names without values.
6. Obtain review from the owning area and D2 for shared contracts/integration. Critical security or failing P0 checks block merge.

Configure the private remote to require the CI `verify` job and at least one authorized review for `main`. These hosted settings remain pending until an authorized repository administrator configures and verifies them.
