Base: 227b7f4c0550404327663e250ab10d7b6d4b0094

## 🎯 What

Enforce EA-04 in the repository. When a contributor adds the 401st counted line to a TypeScript module, ESLint must report `max-lines` at error. A file with 400 counted lines passes this rule. Blank lines and comment-only lines do not count. Keep the switch on PR #1915 after the prerequisite splits land.

## 🧠 Why

G8 requires a 400-line module limit. The current repository config enforces other size checks but lacks this file limit. The previous rslint inventory is obsolete. The director's ESLint scan on the Base found **214 files over 400** across 5,954 scanned paths, including the temporary probe in the scan scope. There were 73 findings in packages, 19 in tools and 122 in ze-factory. The latter now contains repository tools and shares the existing `CODE` scope with packages and tools. The real tools lint target confirmed all 19 tools errors with the proposed row.

The earlier split dependencies recorded on the tracker are closed. New work and moves since that inventory mean the error setting still breaks the repository. Keep the gate separate from the splits. The complete measured inventory and its owners appear below. Refresh it before activation. Do not waive oversized files, tables or tests.

## ✅ Acceptance criteria

1. **Given** `tools/lint-fixtures/violations/too-long-file.ts` with 401 counted lines, **when** both hosts lint the violation folder, **then** ESLint alone reports `max-lines` for it. See [LH-1805-01] in `tools/lint-fixtures/test/hosts/core.spec.ts`.
2. **Given** `tools/lint-fixtures/clean/at-the-limit.ts` with 400 counted lines, **when** both hosts lint the clean folder, **then** the file passes. See [LH-07] in `tools/lint-fixtures/test/hosts/regressions.spec.ts`.
3. **Given** the root configs, **when** the rule entries are read, **then** one ESLint block covers `packages/**/*.ts`, `tools/**/*.ts` and `ze-factory/**/*.ts` in that order, with `['error', { max: 400, skipBlankLines: true, skipComments: true }]`. No block excludes files or weakens that setting. Oxlint does not enable it. See [MLC-01], [MLC-02] and [MLC-03] in `tools/lint-fixtures/test/max-lines-config.spec.ts`.
4. **Given** existing callers, **when** the gate lands, **then** no caller changes and behavior is unchanged. Check the existing repository rows, hosts and changed-lint suites listed under Readers.
5. **Given** the PR, **when** the full check runs, **then** every gate passes. Include the host and config specs above, the affected projects' lint and typecheck, and the repository preflight locally and in CI.

## 🔍 Lint & CLI

DL-366 (#2276) supersedes DL-299. ESLint owns this built-in rule. The root `rslint.config.ts` is gone. Its replacement for this setting is the borrowed rule list in `tools/config/lint/borrowed.ts`, consumed through `eslint.config.ts`. Use the same code scope as complexity and depth. The repository's tool packages now include ze-factory. No public preset, API, runtime, CLI output format or migration changes. Keep ESLint's own message.

## 🚫 Out of scope

File splits belong to the dependencies below. No new lint engine, user preset, per-file disable, pending list, baseline change or separate CI target.

## 🛠️ How (one PR closes this issue)

**Backbone** — None. No callable, type or stub changes. The existing lint gate keeps working throughout RED. Enable the rule in GREEN only after the clean scan.

**Tests first (RED)**

### tools/lint-fixtures/test/hosts/core.spec.ts

- Who: RED, then test review.
- What: Resolve the sole conflict in the director's merged scratch tree and repair [LH-1805-01].
- Where: In `ROWS` after [LH-1795-2] and before [LH-1797-01].
- When: At conflict resolution, before refreshing the RED tests.
- Why: AC1. Taking the branch hunk alone drops main's host rows. Taking main alone loses the boundary case.
- How: Keep main's complete array, including [LH-1797-01] through [LH-1804-18], and main's imports, test loop and helpers. Insert the branch case once as its own object with `id: 'LH-1805-01'`, `file: 'too-long-file.ts'`, `title: 'a file of 401 lines is reported by eslint'`, `owner: 'eslint'`, and `rules: { eslint: 'max-lines' }`. Drop the obsolete rslint key. Keep the standard ownership verdict so the other host cannot report a duplicate.

### tools/lint-fixtures/test/max-lines-config.spec.ts

- Who: RED, then test review.
- What: Replace the old rslint loader and removed `tools/scripts/airlocks/script-io.ts` import. Read the actual root ESLint flat config and oxlint JSON. Keep the exact entry and one-holder assertions.
- Where: The rule constants, loaders and cases previously named [ML-01] to [ML-03].
- When: Together with the host repair, before freezing the tests again.
- Why: AC3. The old IDs already belong to `packages/lint/test/rules/no-mixed-rate-limiters.spec.ts`. The MLC prefix is free on this Base.
- How: Use the existing kernel guard and `parsePayload` and `repoRoot` from `tools/lint-fixtures/test/hosts/expectations.ts`. Fail on read, import or parse failure. [MLC-01] expects exactly one files/entry pair. [MLC-02] is a passing regression that checks both plain and namespaced keys in root and overrides, with a nonempty rule set. [MLC-03] expects exactly one empty ignores list paired with the exact rule entry. The measured candidate is below with the ID correction applied.

<details>
<summary>Config spec for RED</summary>

```ts
import { ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { parsePayload, repoRoot } from './hosts/expectations.ts';

const RULE = 'max-lines';
const SCOPE = ['packages/**/*.ts', 'tools/**/*.ts', 'ze-factory/**/*.ts'];
const EXPECTED_ENTRY = ['error', { max: 400, skipBlankLines: true, skipComments: true }];

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) return [];
  const list: readonly unknown[] = value;
  return list;
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const holdersOfRule = async (): Promise<readonly Record<string, unknown>[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'eslint.config.ts')).href);
  ok(isRecord(loaded));
  return asList(loaded['default']).filter(isRecord).filter((block) => RULE in rulesOf(block));
};

describe('max-lines in the root configs', () => {
  it('[MLC-01] eslint limits files in packages and tools to 400 lines', async () => {
    const holders = await holdersOfRule();
    expect(holders.map((block) => [block['files'], rulesOf(block)[RULE]])).toStrictEqual([
      [SCOPE, EXPECTED_ENTRY],
    ]);
  });

  it('[MLC-02] [regression] oxlint does not enable max-lines', async () => {
    const config = await parsePayload(readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8'));
    ok(isRecord(config));
    const blocks = [config, ...asList(config['overrides']).filter(isRecord)];
    const ids = blocks.flatMap((block) => Object.keys(rulesOf(block)));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => id === RULE || id.endsWith(`/${RULE}`))).toStrictEqual([]);
  });

  it('[MLC-03] no eslint block excludes files or relaxes the limit', async () => {
    const holders = await holdersOfRule();
    expect(holders.map((block) => [asList(block['ignores']), rulesOf(block)[RULE]])).toStrictEqual([
      [[], EXPECTED_ENTRY],
    ]);
  });
});
```

</details>

**Implementation (GREEN)**

### tools/config/lint/borrowed.ts

- Who: GREEN, then code review.
- What: Add a single built-in rule to `BORROWED_ROWS`.
- Where: After `limit('max-depth', DEPTH_LIMIT)`, before the array-type entry.
- When: Only after all prerequisite splits, a fresh clean scan of main and test review.
- Why: AC1 and AC3. The existing `on` helper creates a root error. The numeric `limit` helper cannot express both skip options.
- How: Use the existing imports and constants. Leave the user catalogue, function limit, scope definitions and other host unchanged.

```ts
    {
      id: 'max-lines',
      host: ESLINT,
      internal: [on(CODE, [{ max: 400, skipBlankLines: true, skipComments: true }])],
    },
```

## Readers and verification

- `tools/config/lint/index.ts` passes the borrowed rows to `@better-effect/tools-lint-config`. `packages/tools/lint-config/src/settings.ts` defines `on`. `tools/config/lint/scope-names.ts` and `tools/config/lint/scopes.ts` already define and expand `CODE`. `eslint.config.ts` spreads the generated ESLint blocks. No schema, import or public name changes.
- `packages/tools/repo-checks/test/lint-config/repo-scopes.ts` combines borrowed and catalogue rows. `packages/tools/repo-checks/test/lint-config/repo-borrowed-rows.spec.ts` and `packages/tools/repo-checks/test/lint-config/repo-hosts.spec.ts` passed with the candidate, including the one-host checks. `packages/tools/repo-checks/test/lint-rules/check-lint-rule-rows-repo.spec.ts` and `packages/tools/repo-checks/test/lint/no-shared-copy.spec.ts` keep the existing row shape and paths. `tools/lint-fixtures/test/modern-ways-config.spec.ts` selects its own IDs. No public preset or generated oxlint rule is added.
- `tools/scripts/test/changed-lint-baseline.spec.ts` and `tools/scripts/test/changed-lint-rules.spec.ts` passed with the row. The changed-only baseline and `.oxlintrc.json` stay unchanged. `tools/config/changed-lint/scope.ts` excludes this PR's config and fixture paths. **Unconverted files** — not measured individually. The patched changed-lint run exited 0 with 0 files and 0 findings. It supplies no conversion evidence.
- `tools/lint-fixtures/test/hosts/expectations.ts` already loads both hosts and checks owner and non-owner. `tools/lint-fixtures/test/hosts/regressions.spec.ts` and `tools/lint-fixtures/test/yagni-preset.spec.ts` already check the clean folder. `tools/lint-fixtures/tsconfig.json` includes the fixture folders. `tools/tsconfig.spec.json` and `tools/rstest.config.ts` discover the specs by glob. `tools/project.json` runs the fixture group and excludes the intentional violation folder from normal lint. `.oxfmtrc.json` already ignores violations. No path list changes.
- **Test IDs** — Keep the existing host ID. Rename only the three conflicting config IDs to MLC-01 through MLC-03. No ledger entries. No BDD comments in specs.
- **Hostile input** — None in production. This adds a static config entry with no caller-supplied object. Test loaders consume repository-owned config, require records and fail if either config cannot be loaded.
- **Input forms and near misses** — ESLint already parses TypeScript. No new matcher. Count nonblank code lines regardless of import style, names, nested expressions, strings or line endings. A blank or comment-only line is excluded by the exact options [MLC-01]. A line of code with a trailing comment still counts. Boundary cases are [LH-07] and [LH-1805-01]. Missing, repeated, disabled, ignored or relaxed entries fail [MLC-01] or [MLC-03]. Root and override oxlint keys, including qualified keys, fail [MLC-02] if present. `max-lines-per-function` is a distinct rule and stays unchanged.
- **Interruptions** — None in production. No new state, wait, write or retry. A failed config import, file read or host run fails the corresponding test.
- **System change** — Existing lint target only. No new CI step or backbone. Keep the root check active throughout. Run the pre-push lint and typecheck of affected projects on the resolved RED head, freeze the reviewed tests, then verify the GREEN head with the full preflight. Never enable the rule on a nonempty inventory.

## Measurements

The PR head `b56a55a4ce47d5a3565e46df343ed4684a0c5e66` reproduced the three failures of [CI run 47679426038](https://github.com/better-effect/effect/actions/runs/47679426038). The host spec failed 1 of 12 and the config spec failed 2 of 3. No extra failing case was found. The director confirmed only the conflict above.

On the Base, with both branch fixtures and the RED edits, [LH-1805-01] failed because ESLint did not report the rule. The two positive config assertions saw no holder. The oxlint regression passed. With the GREEN row, the host, config and regression suites passed 36, 3 and 8 cases respectively. The changed-lint baseline, changed-lint rules, borrowed row and host ownership suites passed 6, 18, 35 and 10 respectively. The probe used the original ML IDs before the title-only MLC correction. Rerun after renaming. These are isolated runs, not a full check.

For each listed spec, the director ran `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false` with the project-relative spec path from its project directory. Reproduce on main by retaining the branch fixtures, applying the two RED blocks, then adding the GREEN row for the second run. `pnpm nx run tools:changed-lint --output-style=static` covered no files. `pnpm nx run tools:lint --output-style=static` with the row exited 1 with 19 ESLint max-lines errors and two unrelated ESLint naming warnings. The full check is outstanding.

<details>
<summary>Reproducible main inventory and ownership of all 214 findings</summary>

Run on clean main without the PR's deliberate violation. Submit the following as a temporary `tools/lint-fixtures/test/max-lines-scan.spec.ts` via the director's scratch test request. From `tools` the command is `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false lint-fixtures/test/max-lines-scan.spec.ts`. Do not commit the probe. It prefilters by raw size and delegates counting to ESLint. Inspect every diagnostic, including parse errors. The empty-array assertion failed on this Base. It must pass before activation. On the PR itself use the real lint targets and verify the intentional 401-line violation separately.

```ts
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

it('[EA04-SCAN] records files over the limit', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const files = globSync(['packages/**/*.ts', 'tools/**/*.ts', 'ze-factory/**/*.ts'], {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**', '**/out-tsc/**', '**/.nx/**'],
  });
  const linter = new Linter({ cwd: root });
  const findings = [];
  for (const file of files) {
    const source = readFileSync(path.join(root, file), 'utf8');
    if (source.split(/\r\n|[\r\n\u2028\u2029]/u).length <= 400) continue;
    const messages = linter.verify(source, {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      rules: { 'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }] },
    }, { filename: file, allowInlineConfig: false });
    for (const item of messages) findings.push([file, item.ruleId, item.message]);
  }
  console.log(JSON.stringify({ scanned: files.length, count: findings.length, findings }));
  expect(findings).toStrictEqual([]);
}, 180000);
```

| Split issue | Path at Base | Counted lines |
| --- | --- | ---: |
| #1978 | `tools/scripts/test/llms.spec.ts` | 843 |
| #2170 | `tools/scripts/lint-api.ts` | 591 |
| #2171 | `tools/scripts/llms.ts` | 451 |
| #2386 | `packages/tools/hooks/test/staged-checks.spec.ts` | 527 |
| #4524 | `tools/lint-fixtures/test/hosts/rstest.spec.ts` | 772 |
| #5104 | `packages/cache/test/memo-handle.spec.ts` | 410 |
| #5381 | `tools/lint-local/fixed-list.ts` | 557 |
| #5471 | `packages/wire/src/wire.ts` | 607 |
| #5506 | `packages/tools/repo-checks/test/conformance/handle-state.spec.ts` | 527 |
| #5775 | `tools/scripts/test/doc-pages.spec.ts` | 727 |
| #5777 | `packages/cli/test/check-fix-agent-checkout.e2e.spec.ts` | 419 |
| #5777 | `packages/cli/test/check-fix-agent-workspace.spec.ts` | 436 |
| {{issue:edgetests}} | `ze-factory/support/testkit/test/fakes.spec.ts` | 417 |
| {{issue:edgetests}} | `ze-factory/support/process-docs/test/process-doc.spec.ts` | 618 |
| {{issue:edgetests}} | `ze-factory/support/pick/test/pick.spec.ts` | 1446 |
| {{issue:edgetests}} | `ze-factory/support/dependency-audit/test/dependency-audit.spec.ts` | 427 |
| {{issue:edgetests}} | `ze-factory/jobs/triage/test/intake-kinds.spec.ts` | 413 |
| {{issue:edgetests}} | `ze-factory/jobs/pr-care/test/job.spec.ts` | 933 |
| {{issue:edgetests}} | `ze-factory/jobs/pr-care/test/move.spec.ts` | 478 |
| {{issue:edgetests}} | `ze-factory/jobs/polish/test/job.spec.ts` | 469 |
| {{issue:edgetests}} | `ze-factory/contracts/model/test/director-fault.spec.ts` | 521 |
| {{issue:edgetests}} | `ze-factory/apps/worker-report/test/cost.spec.ts` | 431 |
| {{issue:edgetests}} | `ze-factory/apps/worker-report/test/worker-report-t3.spec.ts` | 473 |
| {{issue:edgetests}} | `ze-factory/apps/worker-report/test/worker-report.spec.ts` | 531 |
| {{issue:edgetests}} | `ze-factory/apps/tap-bridge/test/feeds.spec.ts` | 612 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/dom.spec.ts` | 1172 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/item-view.spec.ts` | 1171 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/model-board.spec.ts` | 555 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/model-findings.spec.ts` | 635 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/model-runners.spec.ts` | 901 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/model-totals.spec.ts` | 443 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/proxy.spec.ts` | 597 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/reader.spec.ts` | 959 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/store.spec.ts` | 412 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/view-tabs.spec.ts` | 1121 |
| {{issue:edgetests}} | `ze-factory/apps/factory-board/test/view.spec.ts` | 955 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/checks.spec.ts` | 442 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/choose.spec.ts` | 696 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/cli.spec.ts` | 1159 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/git.spec.ts` | 1101 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/harness.spec.ts` | 842 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/otel-report-compare.spec.ts` | 448 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/otel-report.spec.ts` | 636 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/summary.spec.ts` | 462 |
| {{issue:edgetests}} | `ze-factory/apps/cli/test/supervisor.spec.ts` | 598 |
| {{issue:edgetests}} | `ze-factory/adapters/tracker-github/test/pull-graph.spec.ts` | 420 |
| {{issue:edgetests}} | `ze-factory/adapters/tracker-github/test/tracker-lane.spec.ts` | 410 |
| {{issue:edgetests}} | `ze-factory/adapters/tracker-github/test/tracker-modules.spec.ts` | 580 |
| {{issue:edgetests}} | `ze-factory/adapters/telemetry/test/director-reader.spec.ts` | 419 |
| {{issue:edgetests}} | `ze-factory/adapters/session-host-herdr/test/core.spec.ts` | 503 |
| {{issue:edgetests}} | `ze-factory/adapters/host-node/test/detached-jobs.spec.ts` | 471 |
| {{issue:edgetests}} | `ze-factory/adapters/host-node/test/files.spec.ts` | 427 |
| {{issue:edgetests}} | `ze-factory/adapters/git/test/git-claim-ref.spec.ts` | 473 |
| {{issue:infra}} | `ze-factory/support/testkit/src/fake-git.ts` | 510 |
| {{issue:infra}} | `ze-factory/support/process-docs/src/model.ts` | 700 |
| {{issue:infra}} | `ze-factory/support/pick/src/choose.ts` | 505 |
| {{issue:infra}} | `ze-factory/domain/worktrees/src/prepare.ts` | 531 |
| {{issue:infra}} | `ze-factory/domain/work-order/src/input-requests.ts` | 444 |
| {{issue:infra}} | `ze-factory/domain/heavy-queue/src/queue.ts` | 499 |
| {{issue:infra}} | `ze-factory/domain/effects/src/effect-step.ts` | 521 |
| {{issue:domaintests}} | `ze-factory/domain/worktrees/test/ahead.spec.ts` | 413 |
| {{issue:domaintests}} | `ze-factory/domain/worktrees/test/leftover.spec.ts` | 929 |
| {{issue:domaintests}} | `ze-factory/domain/worktrees/test/prepare.spec.ts` | 647 |
| {{issue:domaintests}} | `ze-factory/domain/worktrees/test/room-reuse.spec.ts` | 573 |
| {{issue:domaintests}} | `ze-factory/domain/worktrees/test/worktree.spec.ts` | 909 |
| {{issue:domaintests}} | `ze-factory/domain/work-order/test/inputs.spec.ts` | 778 |
| {{issue:domaintests}} | `ze-factory/domain/work-order/test/plan-measures.spec.ts` | 419 |
| {{issue:domaintests}} | `ze-factory/domain/work-order/test/route.spec.ts` | 566 |
| {{issue:domaintests}} | `ze-factory/domain/work-order/test/work-order-text.spec.ts` | 753 |
| {{issue:domaintests}} | `ze-factory/domain/work-order/test/work-order.spec.ts` | 1465 |
| {{issue:domaintests}} | `ze-factory/domain/team-log/test/sweep-log.spec.ts` | 506 |
| {{issue:domaintests}} | `ze-factory/domain/sessions/test/launch-verify.spec.ts` | 455 |
| {{issue:domaintests}} | `ze-factory/domain/sessions/test/launch.spec.ts` | 1405 |
| {{issue:domaintests}} | `ze-factory/domain/sessions/test/session-end.spec.ts` | 498 |
| {{issue:domaintests}} | `ze-factory/domain/sessions/test/sessions.spec.ts` | 1041 |
| {{issue:domaintests}} | `ze-factory/domain/process-rules/test/limits.spec.ts` | 481 |
| {{issue:domaintests}} | `ze-factory/domain/process-rules/test/markers.spec.ts` | 802 |
| {{issue:domaintests}} | `ze-factory/domain/jobs/test/job-lease.spec.ts` | 685 |
| {{issue:domaintests}} | `ze-factory/domain/jobs/test/job-order.spec.ts` | 436 |
| {{issue:domaintests}} | `ze-factory/domain/jobs/test/job-prepare.spec.ts` | 466 |
| {{issue:domaintests}} | `ze-factory/domain/jobs/test/jobs.spec.ts` | 683 |
| {{issue:domaintests}} | `ze-factory/domain/heavy-queue/test/queue-guard.spec.ts` | 429 |
| {{issue:domaintests}} | `ze-factory/domain/heavy-queue/test/queue.spec.ts` | 417 |
| {{issue:domaintests}} | `ze-factory/domain/heavy-queue/test/queued-exec.spec.ts` | 511 |
| {{issue:domaintests}} | `ze-factory/domain/gates/test/ci-executor.spec.ts` | 470 |
| {{issue:domaintests}} | `ze-factory/domain/gates/test/gates.spec.ts` | 941 |
| {{issue:domaintests}} | `ze-factory/domain/eligibility/test/eligibility.spec.ts` | 582 |
| {{issue:domaintests}} | `ze-factory/domain/effects/test/effect-checks.spec.ts` | 413 |
| {{issue:domaintests}} | `ze-factory/domain/effects/test/effects.spec.ts` | 583 |
| {{issue:domaintests}} | `ze-factory/domain/effects/test/rerun-verdict.spec.ts` | 807 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/ahead-pass.spec.ts` | 434 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/claim-first.spec.ts` | 409 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/finish-owner-wait.spec.ts` | 421 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/finish-state.spec.ts` | 494 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/finish-wip.spec.ts` | 502 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/finish.spec.ts` | 1406 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/housekeeping.spec.ts` | 403 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/input-requests.spec.ts` | 564 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/loop-resume.spec.ts` | 411 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/loop.spec.ts` | 1220 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/pool-pass.spec.ts` | 538 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/proposal-edit.spec.ts` | 621 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/proposal-generate.spec.ts` | 844 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/proposal-upkeep.spec.ts` | 420 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/stop.spec.ts` | 970 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/watch-slot.spec.ts` | 526 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/watch.spec.ts` | 643 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/wiring-gating.spec.ts` | 417 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/wiring-heavy.spec.ts` | 659 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/wiring-place.spec.ts` | 601 |
| {{issue:domaintests}} | `ze-factory/domain/director/test/worktree-cleanup.spec.ts` | 475 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/beat.spec.ts` | 668 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/candidates.spec.ts` | 1108 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/claim.spec.ts` | 812 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/escalation.spec.ts` | 507 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/recover.spec.ts` | 595 |
| {{issue:domaintests}} | `ze-factory/domain/claims/test/stage-rebuild.spec.ts` | 473 |
| {{issue:domain}} | `ze-factory/domain/director/src/finish-act.ts` | 406 |
| {{issue:domain}} | `ze-factory/domain/director/src/holds.ts` | 797 |
| {{issue:domain}} | `ze-factory/domain/director/src/loop-context.ts` | 403 |
| {{issue:domain}} | `ze-factory/domain/director/src/loop-finish.ts` | 444 |
| {{issue:domain}} | `ze-factory/domain/director/src/wiring-deps.ts` | 476 |
| {{issue:domain}} | `ze-factory/domain/director/src/testkit/finish-bench.ts` | 411 |
| {{issue:domain}} | `ze-factory/domain/claims/src/candidate-walk.ts` | 506 |
| {{issue:domain}} | `ze-factory/domain/claims/src/recover.ts` | 456 |
| {{issue:edge}} | `ze-factory/contracts/model/src/index.ts` | 562 |
| {{issue:edge}} | `ze-factory/contracts/model/src/model.ts` | 442 |
| {{issue:edge}} | `ze-factory/apps/tap-bridge/src/commands.ts` | 649 |
| {{issue:edge}} | `ze-factory/apps/tap-bridge/src/model/feeds.ts` | 424 |
| {{issue:edge}} | `ze-factory/apps/factory-board/src/view/style.ts` | 493 |
| {{issue:edge}} | `ze-factory/apps/factory-board/src/server/history-reader.ts` | 453 |
| {{issue:edge}} | `ze-factory/apps/cli/src/cli.ts` | 435 |
| {{issue:edge}} | `ze-factory/adapters/host-node/src/detached-jobs.ts` | 434 |
| {{issue:edge}} | `ze-factory/adapters/git/src/git-port.ts` | 414 |
| {{issue:tooltests}} | `tools/scripts/test/api-report-docs.spec.ts` | 433 |
| {{issue:tooltests}} | `tools/scripts/test/api-report.spec.ts` | 421 |
| {{issue:tooltests}} | `tools/scripts/test/changed-lint-public.spec.ts` | 521 |
| {{issue:tooltests}} | `tools/scripts/test/clean-room-check.spec.ts` | 430 |
| {{issue:tooltests}} | `tools/scripts/test/datagram-socket-recipe.spec.ts` | 466 |
| {{issue:tooltests}} | `tools/scripts/test/dns-recipe.spec.ts` | 521 |
| {{issue:tooltests}} | `tools/scripts/test/editor-tooling.spec.ts` | 519 |
| {{issue:tooltests}} | `tools/scripts/test/lint-api-bytes-are-uint8array.spec.ts` | 779 |
| {{issue:tooltests}} | `tools/scripts/test/lint-api-no-duplicate-concept.spec.ts` | 599 |
| {{issue:tooltests}} | `tools/scripts/test/lint-api-sync-twin-naming.spec.ts` | 402 |
| {{issue:tooltests}} | `tools/scripts/test/render-migration-guide.spec.ts` | 441 |
| {{issue:tooltests}} | `tools/scripts/test/runtime-smoke.spec.ts` | 409 |
| {{issue:tooltests}} | `tools/scripts/test/size-check.spec.ts` | 482 |
| {{issue:tooltests}} | `packages/tools/repo-checks/test/agent-director-docs.spec.ts` | 689 |
| {{issue:tooltests}} | `packages/tools/repo-checks/test/lint-rules/no-module-state-fix.spec.ts` | 426 |
| {{issue:tooltests}} | `packages/tools/repo-checks/test/lint-config/repo-borrowed-rows.spec.ts` | 466 |
| {{issue:tooltests}} | `packages/tools/repo-checks/test/lint/no-loop-only-expect.spec.ts` | 487 |
| {{issue:tooltests}} | `packages/tools/repo-checks/test/lint/no-shared-copy.spec.ts` | 602 |
| {{issue:tooltests}} | `packages/tools/queue-verdict/test/queue-verdict.spec.ts` | 419 |
| {{issue:tooltests}} | `packages/tools/plan-readers/test/plan-readers.spec.ts` | 624 |
| {{issue:tooltests}} | `packages/tools/new-package/test/new-package.spec.ts` | 655 |
| {{issue:tooltests}} | `packages/tools/docs-nav/test/docs-nav.spec.ts` | 407 |
| {{issue:tooltests}} | `packages/tools/build-info-check/test/build-info-check.spec.ts` | 432 |
| {{issue:packagetests}} | `packages/wire/test/error-reporter.spec.ts` | 427 |
| {{issue:packagetests}} | `packages/sync/test/channel-close.spec.ts` | 492 |
| {{issue:packagetests}} | `packages/sync/test/channel.spec.ts` | 1182 |
| {{issue:packagetests}} | `packages/sync/test/task-map.spec.ts` | 707 |
| {{issue:packagetests}} | `packages/sync/test/topic.spec.ts` | 517 |
| {{issue:packagetests}} | `packages/sql-pg/test/classify-mssql.spec.ts` | 403 |
| {{issue:packagetests}} | `packages/schema/test/support/json-schema-cases.ts` | 474 |
| {{issue:packagetests}} | `packages/schedule/test/breaker-store.spec.ts` | 446 |
| {{issue:packagetests}} | `packages/core/test/behaviour-scope-rows.spec.ts` | 510 |
| {{issue:packagetests}} | `packages/core/test/structured-concurrency.spec.ts` | 744 |
| {{issue:packagetests}} | `packages/config/test/config.spec.ts` | 686 |
| {{issue:packagetests}} | `packages/cli/test/airlock-library.spec.ts` | 1185 |
| {{issue:packagetests}} | `packages/cli/test/airlock-paths-entry.spec.ts` | 466 |
| {{issue:packagetests}} | `packages/cli/test/app-layout-other-writer.spec.ts` | 463 |
| {{issue:packagetests}} | `packages/cli/test/check-child-check.spec.ts` | 425 |
| {{issue:packagetests}} | `packages/cli/test/check-fix-empty-assertion.spec.ts` | 468 |
| {{issue:packagetests}} | `packages/cli/test/check-fix.spec.ts` | 471 |
| {{issue:packagetests}} | `packages/cli/test/check-lanes.spec.ts` | 602 |
| {{issue:packagetests}} | `packages/cli/test/check-presets.spec.ts` | 669 |
| {{issue:packagetests}} | `packages/cli/test/check-tsc.spec.ts` | 563 |
| {{issue:packagetests}} | `packages/cli/test/check.spec.ts` | 448 |
| {{issue:packagetests}} | `packages/cli/test/codemod.spec.ts` | 407 |
| {{issue:packagetests}} | `packages/cli/test/deps.spec.ts` | 413 |
| {{issue:packagetests}} | `packages/cli/test/effect-bridge-semantics.spec.ts` | 503 |
| {{issue:packagetests}} | `packages/cli/test/init-airlock-placement.spec.ts` | 633 |
| {{issue:packagetests}} | `packages/cli/test/init-policies.spec.ts` | 551 |
| {{issue:packagetests}} | `packages/cli/test/init-recipes.spec.ts` | 520 |
| {{issue:packagetests}} | `packages/cli/test/registry-check.spec.ts` | 427 |
| {{issue:packagetests}} | `packages/cli/test/templates-fs.spec.ts` | 446 |
| {{issue:packagetests}} | `packages/cli/test/templates-http-problem.spec.ts` | 480 |
| {{issue:packagetests}} | `packages/cli/test/templates-http.spec.ts` | 412 |
| {{issue:packagetests}} | `packages/cli/test/upgrade-abort-polish.spec.ts` | 597 |
| {{issue:packagetests}} | `packages/cli/test/upgrade-abort.spec.ts` | 655 |
| {{issue:packagetests}} | `packages/cli/test/support/templates-pool-probe.ts` | 514 |
| {{issue:packagetests}} | `packages/cli/test/bench/bundle.spec.ts` | 420 |
| {{issue:packagetests}} | `packages/cli/test/bench/project-benches.spec.ts` | 472 |
| {{issue:linttests}} | `packages/lint/test/borrowed-typescript-rules.spec.ts` | 473 |
| {{issue:linttests}} | `packages/lint/test/migrate-shadowed-names.spec.ts` | 633 |
| {{issue:linttests}} | `packages/lint/test/presets.spec.ts` | 455 |
| {{issue:linttests}} | `packages/lint/test/typed-rslint.spec.ts` | 452 |
| {{issue:linttests}} | `packages/lint/test/support/catalogue-message-contracts-b.ts` | 405 |
| {{issue:linttests}} | `packages/lint/test/rules/airlock-needs-library-call.spec.ts` | 446 |
| {{issue:linttests}} | `packages/lint/test/rules/bound-hard-deadlines.spec.ts` | 418 |
| {{issue:linttests}} | `packages/lint/test/rules/migrate-bare-member.spec.ts` | 588 |
| {{issue:linttests}} | `packages/lint/test/rules/migrate-cache-resolver.spec.ts` | 415 |
| {{issue:linttests}} | `packages/lint/test/rules/migrate-gen-inline-op-binding.spec.ts` | 491 |
| {{issue:linttests}} | `packages/lint/test/rules/migrate-option.spec.ts` | 1291 |
| {{issue:linttests}} | `packages/lint/test/rules/no-generic-error.spec.ts` | 598 |
| {{issue:linttests}} | `packages/lint/test/rules/no-io-outside-op.spec.ts` | 783 |
| {{issue:linttests}} | `packages/lint/test/rules/no-race-with-sleep.spec.ts` | 406 |
| {{issue:linttests}} | `packages/lint/test/rules/no-traced-single-op.spec.ts` | 457 |
| {{issue:linttests}} | `packages/lint/test/rules/no-unchecked-path.spec.ts` | 799 |
| {{issue:linttests}} | `packages/lint/test/rules/no-zod-classic-in-mini.spec.ts` | 560 |
| {{issue:linttests}} | `packages/lint/test/rules/transient-flag.spec.ts` | 486 |
| {{issue:linttests}} | `packages/lint/test/kit/effect-bindings.spec.ts` | 437 |
| {{issue:linttests}} | `packages/lint/test/kit/type-flags.spec.ts` | 409 |
| {{issue:upgrade}} | `packages/cli/src/upgrade/plan.ts` | 514 |

</details>

## 📐 Standards and patterns

ST-21 keeps the switch in one PR. ST-22 uses conventional test and feature commits. ST-46 keeps the change in the clean room. EA-01 reuses the established scope and helper. EA-04 supplies the 400-line threshold. PC-053 covers inputs and near misses. PC-121 requires descriptive names. DL-219 requires enforcement, DL-295 rules out table exceptions, DL-366 assigns the host, and DL-228, DL-256, DL-275 and DL-296 govern the split work. The gate stays off until the inventory is empty. No exceptions survive activation.

## 🔍 Code review

Review whole files against G8, especially the conflict resolution, generated ESLint scope, absence of overrides, sole reporting host and exact 400/401 boundary. Check for new oversized files after the dependencies merge. Require current full-check evidence.

## ⚠️ Caveats and rollback

- Commit `53bf31b004` already supplied both fixtures and the original tests. Commit `b56a55a4ce` moved the case from `tools/lint-fixtures/test/hosts.spec.ts` into `tools/lint-fixtures/test/hosts/core.spec.ts` after the host split. Keep both fixtures byte-for-byte. The existing draft PR stays open. GREEN never edits these frozen files.
- The [conflict](https://github.com/better-effect/effect/issues/1805#issuecomment-7669579320) and [CI marker](https://github.com/better-effect/effect/issues/1805#issuecomment-7669468427) require the updated RED work. No GREEN commit exists on the branch. Refresh measurements on current main after the blockers close. If new findings appear, track the necessary splits before enabling the gate.
- The [DL-295 decision](https://github.com/better-effect/effect/issues/1753) and [DL-366 decision](https://github.com/better-effect/effect/issues/2276) settle the old assumptions. #2386 follows the moved staged-checks spec. #2170 already carries the split proposed in [#2548](https://github.com/better-effect/effect/issues/2548#issuecomment-8272828493). #2171 covers the source split also described by #5190. #1978 follows both and owns the llms spec. #4054 tracks the broader tool moves. #4438 and #5057 concern different files.
- Roll back the switch and its tests together by reverting this PR. Keep the independent splits.

## 🔗 Dependencies

**Depends on:** #1978 · #2386 · #4524 · #5104 · #5381 · #5471 · #5506 · #5775 · #5777 · {{issue:edgetests}} · {{issue:infra}} · {{issue:domaintests}} · {{issue:domain}} · {{issue:edge}} · {{issue:tooltests}} · {{issue:packagetests}} · {{issue:linttests}} · {{issue:upgrade}}

#1978 depends on #2170 and #2171. Their source moves are included through that chain. The inventory assigns each remaining path to one split. Verify each successor module on the refreshed Base.

## 📝 Links

Epic #1747 · continuation #1878 · PR #1915 · `docs/architecture/arc42/G8-platform-conventions.md` EA-04
