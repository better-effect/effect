Base: cccaef4943fd326ab0b44ca5fdeb693b130fff7c

## 🎯 What

The merge queue runs the `no-stubs` check in error mode, so a `notImplemented()` stub fails the merge-group run. A pull request run keeps the warning mode.

## 🧠 Why

- Owner decision Q97 ([ANSWER on #703](https://github.com/better-effect/effect/issues/703#issuecomment-7361313597)): `no-stubs` warns locally and in PR CI, and fails in the merge queue and at the GREEN handoff.
- DL-255: "the code reviewer adds a merge-ready PR to the queue and the queue runs the full check and merges."
- The request was written for `.github/workflows/merge-queue.yml`. That file is gone from `origin/main`. `.github/workflows/ci.yml` now runs on `pull_request` and on `merge_group`, and `[MQ-03]` of `packages/tools/repo-checks/test/ci-workflow-verdict.spec.ts` keeps it the only workflow of the queue.
- The step `No notImplemented() stub remains (pnpm nx run-many -t no-stubs -p tools)` of `ci.yml` sets no `STUBS`. `readMode` of `tools/scripts/check-no-stubs.ts` reads an unset value as `warn`, so a stub only prints a warning in the queue. The GREEN preflight already uses error mode (`tools/config/preflight/preflight.json`).
- `[SC-09]` of `tools/scripts/test/check-no-stubs-wiring.spec.ts` pins `ci.yml` to hold no `STUBS`. With one workflow for both events, that pin contradicts Q97.

## ✅ Acceptance criteria

1. **Given** `.github/workflows/ci.yml`, **when** it runs for a `merge_group` event, **then** the stub step gets `STUBS=error`. **[SC-27]**
2. **Given** `.github/workflows/ci.yml`, **when** it runs for a `pull_request` event, **then** the stub step gets `STUBS=warn`, and no other line of the file names `STUBS`. **[SC-27]**
3. **Given** the process text that describes the queue, **when** this issue merges, **then** {{issue:process-text}} owns its correction.
4. **Given** the callers that did not change (`scripts.check`, the preflight, the `no-stubs` target), **when** they run, **then** they use the same mode as before. **[SC-09]**
5. **Given** the PR, **when** the full check runs, **then** every gate passes.

### Reworded criteria, for plan review

| No. | Old text | New text | Reason |
| --- | --- | --- | --- |
| 1 | `merge-queue.yml`: the "Full gate (pnpm check)" step has `STUBS: error` in its `env`, and a spec case asserts it | criterion 1 | the file and the step are gone; the queue runs `ci.yml` |
| 2 | `ci.yml` still sets no `STUBS` (SC-09) | criterion 2 | one file serves both events; the purpose, a warning in PR CI, stays |
| 3 | `docs/agent-guide/prerequisites.md` row S-3 and `docs/process.md` "Gates" describe error mode in the queue and name no pending follow-up | criterion 3 | both files moved to `ai-sdlc/`, and a product plan holds no process path; the work moves to {{issue:process-text}} |

## 📦 Public API & types · 🔍 Lint & CLI · 📚 Docs & migration

No change.

## ⚙️ Runtime & behaviour

The step gets `STUBS: ${{ github.event_name == 'merge_group' && 'error' || 'warn' }}`. `error` is a non-empty string, so the expression gives `error` for a merge group and `warn` for every other event. The target `no-stubs` has `"cache": false`, so a result of the warning mode never stands in for the error mode.

The rules of this plan and their cases:

| Rule | Case |
| --- | --- |
| the exact mode expression, on the stub step | SC-27 |
| `STUBS` stands on one line of `ci.yml` only | SC-27 |
| `STUBS=error` exits 1 on a stub, and `warn` exits 0 | SC-02, SC-01 (exist) |
| the header comment of `ci.yml` | no case: it is a comment |

SC-27 compares the text of the workflow. No local run evaluates the expression of GitHub Actions.

## 🚫 Out of scope

- The process text under `ai-sdlc/`: {{issue:process-text}}.
- `tools/scripts/check-no-stubs.ts`: its modes already do what Q97 asks.

## 🛠️ How (one PR closes this issue)

**Tests first (RED)**

### tools/scripts/test/check-no-stubs-wiring.spec.ts

- Who:   RED writes it, red review checks it
- What:  `[SC-09]` loses its two assertions about `ci.yml` and gets the title `[SC-09] [regression] the repository runs the check, warns by default and fails at the two error places`. New case `[SC-27] the stub step of ci.yml sets error mode in a merge group and warn mode on a pull request`.
- Where: project `tools`, test group `test-frozen-gates`; no new import
- When:  first commit of the PR; no backbone commit
- Why:   criteria 1, 2 and 4; Q97
- How:
  1. In `[SC-09]`, delete the assertion that `ci.yml` does not contain `STUBS`, and the assertion on `workflowStep(...)`. Keep all others.
  2. Add `[SC-27]` after it in the same `describe`:

     ```ts
     it('[SC-27] the stub step of ci.yml sets error mode in a merge group and warn mode on a pull request', () => {
       const mode = "STUBS: ${{ github.event_name == 'merge_group' && 'error' || 'warn' }}";
       const step = workflowStep(
         'No notImplemented() stub remains (pnpm nx run-many -t no-stubs -p tools)',
       );
       expect(step).toStrictEqual([
         'run: pnpm nx run-many -t no-stubs -p tools --output-style=static',
         'env:',
         mode,
       ]);
       const lines = readRepo(REPO_ROOT, '.github/workflows/ci.yml').split('\n');
       const modes = lines.filter((line) => line.includes('STUBS')).map((line) => line.trim());
       expect(modes).toStrictEqual([mode]);
     });
     ```

  3. Run the spec alone: `[SC-27]` fails on an assertion, and `[SC-09]` passes.

**Implementation (GREEN)**

### .github/workflows/ci.yml

- Who:   GREEN writes it, code review checks it
- What:  three added lines, none removed or changed
- Where: the header comment, and the job `gates`
- When:  after the RED sha, and after a person added the entry for issue 1731 to `commitAllow` in `ze-factory/config/ze-factory.json`
- Why:   criteria 1 and 2; Q97
- How:
  1. After the header line that ends with `passes the queue too.`, add:

     ```yaml
     # One difference: a notImplemented() stub warns on a pull request and fails a merge group (Q97).
     ```

  2. Directly after the `run:` line of the step `No notImplemented() stub remains (...)`, add these lines, with 8 and 10 leading spaces:

     ```yaml
             env:
               STUBS: ${{ github.event_name == 'merge_group' && 'error' || 'warn' }}
     ```

  3. Add no other line, also no empty line: the director compares the added lines with the entry and commits the file one time.
  4. Run the spec again: `[SC-09]` and `[SC-27]` pass.

**Backbone:** none. The change adds no type and no function.

**Readers of the changed files**

- `ci.yml` is read by the specs of `packages/tools/repo-checks/test/` (such as `ci-workflow.spec.ts`, `ci-workflow-verdict.spec.ts`, `docs-ci-wiring.spec.ts` and `pr-size-wiring.spec.ts`): all pass with the patch.
- `ci.yml` is named in `generated-paths.spec.ts`, `check-built-globals.spec.ts` and `check-red-scope-wiring.spec.ts` of `tools/scripts/test/`: all pass with the patch.
- Specs under `ze-factory/` hold the path of `ci.yml` as sample data or for the `commitAllow` rule. They were not run on the patch; the full check covers them.
- No file imports `check-no-stubs-wiring.spec.ts`.

**Tables that do not apply**

- Hostile input: none. No code that reads an object changes.
- Input forms and near misses: none. No reader or matcher changes.
- Interruptions: none. The change waits for nothing and writes nothing.

**Measurements**, by the director at `cccaef4943fd326ab0b44ca5fdeb693b130fff7c`:

| Run | Patch | Result |
| --- | --- | --- |
| `check-no-stubs-wiring.spec.ts` | RED part only | 2 tests, 1 failed: `[SC-27]`, `AssertionError` |
| `check-no-stubs-wiring.spec.ts` | whole | 2 tests, 0 failed |
| `check-no-stubs.spec.ts` | whole | 15 tests, 0 failed |
| `generated-paths.spec.ts` | whole | 16 tests, 0 failed |
| `check-built-globals.spec.ts` | whole | 33 tests, 0 failed |
| `check-red-scope-wiring.spec.ts` | whole | 6 tests, 0 failed |
| `tools-repo-checks:test` | whole | 965 tests, 0 failed |
| `tools:changed-lint` | whole | 1 file, 0 findings |

- Not run: the whole target `tools:test`. It is too long for one request, so the specs that read the changed files ran alone.
- A search of `packages/*/src`, `packages/tools/*/src` and `tools/scripts/*.ts` for `notImplemented` found no stub on `origin/main`. The hits are the helper, its re-export and the tools that name it.
- Size: 3 added lines outside spec files.
- Unconverted files: none. `changed-lint` has no finding in the touched spec.

**Verification**

- [ ] `[SC-27]` fails at RED on an assertion and passes at GREEN
- [ ] CI is green on the pull request
- [ ] The merge-group run of this PR logs the stub step with `STUBS: error`

## 📐 Standards and patterns

- ST-21 Issues — one concern, one PR
- ST-22 Conventional Commits — `test(tools): …`, then `ci: …`
- ST-46 Banned languages and frameworks — clean room: no upstream code is read
- EA-01 — one expression on the existing step; no new job, step or script
- PC-121 Meaningful names — `mode`, `step`, `lines`, `modes`
- PC-053 Specify fully — both events have a stated mode

## 🔍 Code review

- Riskiest part: the expression. A wrong event name gives `warn` in the queue with no error. Check it against the `merge_group` trigger of the same file.

## ⚠️ Caveats and rollback

- A green pull request that still holds a stub now leaves the queue. Q97 asks for that, and the header comment says it.
- Rollback: revert the PR. The queue then warns again.

## 🔗 Dependencies

**Depends on:** #703 (closed) · **Related:** #668, #1374, #1670, {{issue:process-text}} · **Spec / Decision:** owner decisions Q97 and DL-255

A person must add the `commitAllow` entry before RED starts. The question on this issue holds its text.
