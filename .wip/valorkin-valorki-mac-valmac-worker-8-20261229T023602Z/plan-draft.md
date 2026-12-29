## 🎯 What

Verify the five corrections from plan review round 7 of #494. Keep #4523 open until the change lands and the merged code passes the required checks.

Base: acee10bd3949c75db983e84b26978f0247488a3d

## 🔗 Dependencies

Blocked by #494. Its [plan](https://github.com/better-effect/effect/issues/494) says `Folds #4523`. PR #2871 is open. At this base, `CONVERTERS` in `packages/cli/src/repair-estree.ts` ends with the arrow-function converter. It has no type-node entries and the file has no `groupedTypeOf`.

## 🧠 Why

The original trial passed the specs but produced 18 TS7006 errors in `cli:typecheck`. The round 7 review of #494 reported that wrapping the last converter or using `Object.freeze<readonly Converter[]>([…])` fixed the errors. Those results describe the trial. The merged code still needs verification.

The plan of #494 records the following corrections for PR #2871 at `84ddc679`.

1. In `packages/cli/src/repair-estree.ts`, the last converter is `(node) => groupedTypeOf(node)`. The plan explains why the bare function fails the type check.
2. In `packages/cli/test/codemod-op-spec-recover-handlers.spec.ts`, `CHECK` imports the type `guarded` from `./a.ts` for the two pins.
3. In `packages/cli/test/repair-generic-combinator.spec.ts`, locate the `[T-1371]` assertion by `coreTypeImports(text)` and the expected value `['Deps', 'ErrorOf']`. This replaces the stale line number.
4. The internal types already exist on the branch, so no backbone is needed. The readers section names `packages/cli/src/repair-use-fixes.ts` and `packages/cli/src/repair-type-names.ts` as callers of the repair view and records unchanged signatures.
5. The plan cites `ai-sdlc/repository/knowledge/scope.md` for the rule that RED changes frozen specs. It has removed the reference to DL-194, which sets dogfood scope.

## ✅ Acceptance criteria

1. **Given** the merged PR of #494, **when** `cli:typecheck` runs, **then** it exits 0 with the type-node entries in `CONVERTERS`.
2. **Given** the plan of #494, **when** a reader follows points 2 to 5, **then** each one is corrected in the text, or #494 is closed and the point no longer applies.
3. **Given** existing callers, **when** the lint and cli specs run on the merged PR of #494, **then** behaviour is unchanged.
4. **Given** the PR of #494, **when** `pnpm check` runs, **then** every gate passes.

## 🛠️ How

RED files: none

This issue verifies work delivered by #494. It changes no repository files and needs no separate PR, backbone or generated output.

- AC 1. After merge, identify the delivering PR and the commit checked on `origin/main`. Inspect the type-node entries in `CONVERTERS` and request the director's `cli:typecheck` report on that main revision. Record the exit code.
- AC 2. Compare the plan of #494 with points 2–5 above. The current text covers all four points.
- AC 3. Check the lint and CLI spec results for the merged change, including the repair view in `packages/cli/test/repair-estree.spec.ts` and the two specs above. Request any missing results from the director.
- AC 4. Confirm the delivering PR's CI shows every gate of `pnpm check` passed. Record the run and its revision.

Submit the evidence for all four criteria for review under `VERIFIED` only after delivery and successful checks. If PR #2871 closes without merging, recheck what landed under #494 before drawing a conclusion.

## 🔍 Scope and review

Focus on the merged converter list and its contextual typing. A passing spec run alone cannot establish AC 1. The plan-base report found no listed file changed since `ffe74a56be9129acd1a7fa20914d982f8621bdc3`. No new trial was run. Changed-lint has no file to measure for this issue.

Public API, types, runtime, CLI, lint and documentation have no separate changes here. Readers, hostile inputs, input forms, near misses and interruptions have no additional cases because this issue introduces no code. There is no separate change to roll back.

ST-21 keeps verification on this issue and implementation on #494. ST-22, ST-46, EA-01 and PC-121 apply to the delivering change. This issue adds no commits, dependencies on libraries or public names.

## 🚫 Out of scope

- Changing, throwing or proxied properties of a spec node belong to #4378.
- Quoted and optional members on the direct-yield path belong to #4371.

Epic #242 · PR #2871
