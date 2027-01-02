import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FROZEN_PATHS } from '@better-effect/zf-model';
import { FAKE_SHA, SAMPLE_MAIN_CLONE, fakeGit } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { frozenPaths } from '../src/gate-frozen.ts';
import type { Step } from '../src/gate-types.ts';

const FROZEN = 'f'.repeat(40);
const MAIN_SHA = 'b'.repeat(40);
const OWN_COMMIT = '1'.repeat(40);
const SPEC = 'tools/test/x.spec.ts';
const OWN = `${SAMPLE_MAIN_CLONE}|${FAKE_SHA}|${FROZEN},origin/main|true`;
const ALL = `${SAMPLE_MAIN_CLONE}|${FAKE_SHA}|${FROZEN},origin/main|false`;
const CAUSE = `gate-tool-fault: frozen-paths: cannot compare ${SPEC}`;

function touching(files: readonly string[]): FakeGit {
  return fakeGit({
    remote: { 'origin/main': MAIN_SHA },
    commitLists: { [OWN]: [OWN_COMMIT], [ALL]: [OWN_COMMIT] },
    changedBy: { [`${OWN_COMMIT}^..${OWN_COMMIT}`]: files },
    known: [OWN_COMMIT, FAKE_SHA],
  });
}

async function stepOf(git: FakeGit): Promise<Step> {
  const site = {
    d: { git },
    i: {
      frozenSha: FROZEN,
      worktree: '/work/wt',
      mainClone: SAMPLE_MAIN_CLONE,
      commands: { frozenPaths: DEFAULT_FROZEN_PATHS },
    },
  };
  const out = await run(frozenPaths(site));
  return out.kind === 'ok' ? out.value : { kind: 'failed', cause: `run ${out.kind}` };
}

describe('the compare of the frozen-paths gate', () => {
  it('[GFP-22] a merge base that git refuses is a runner fault with the path and the reason (exceptional)', async () => {
    const git = touching([SPEC]);
    git.failNext('mergeBase', 'fatal: bad object', 'no base');
    expect(await stepOf(git)).toStrictEqual({
      kind: 'failed',
      cause: `${CAUSE} with the RED commit plus main: fatal: bad object`,
    });
  });

  it('[GFP-23] a merge check that git refuses is a runner fault with the first line of git (exceptional)', async () => {
    const git = touching([SPEC]);
    git.failNext('mergeCheck', 'fatal: bad tree\nmore text', 'merge-check-failed');
    expect(await stepOf(git)).toStrictEqual({
      kind: 'failed',
      cause: `${CAUSE} with the RED commit plus main: fatal: bad tree`,
    });
  });

  it('[GFP-24] a diff that fails with no text of git is a runner fault with the message of the error (exceptional)', async () => {
    expect(await stepOf(touching([SPEC]))).toStrictEqual({
      kind: 'failed',
      cause: `${CAUSE} with the RED commit plus main: unknown revision`,
    });
  });

  it('[GFP-25] three touched paths give the first path and the count of the others (exceptional)', async () => {
    const step = await stepOf(touching([SPEC, 'tools/test/y.spec.ts', 'tools/test/z.spec.ts']));
    expect(step).toStrictEqual({
      kind: 'failed',
      cause: `${CAUSE} and 2 more with the RED commit plus main: unknown revision`,
    });
  });

  it('[GFP-26] [regression] an own commit that touched no frozen path passes and reads no merge base (valid)', async () => {
    const git = touching(['src/a.ts']);
    expect(await stepOf(git)).toStrictEqual({ kind: 'ok' });
    expect(git.calls.map((call) => call.method)).not.toContain('mergeBase');
  });
});
