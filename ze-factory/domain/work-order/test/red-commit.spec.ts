import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { Marker } from '@better-effect/zf-process-rules';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { fakeGit } from '@better-effect/zf-testkit';
import {
  RED_COMMIT_FILE,
  RED_ROUNDS_FILE,
  redCommitInput,
  redRoundsInput,
} from '../src/red-commit.ts';

const SHA = 'd'.repeat(40);
const PATCH = 'diff --git a/x b/x\n+new case\n';

function ready(sha: string): Marker {
  const firstLine = `RED READY round=1 worker=w ${sha === '' ? '' : `sha=${sha}`}`;
  return {
    key: 'tests-ready',
    firstLine,
    body: firstLine,
    url: 'https://x/1',
    createdAt: '2026-12-01T00:00:00Z',
    id: 1,
    on: 'pr',
    kind: 'comment',
  };
}

async function inputOf(git: ReturnType<typeof fakeGit>, markers: readonly Marker[]) {
  return valueOf(await run(redCommitInput({ git, mainClone: '/main' }, markers)));
}

async function roundsOf(git: ReturnType<typeof fakeGit>, markers: readonly Marker[]) {
  return valueOf(await run(redRoundsInput({ git, mainClone: '/main' }, markers)));
}

describe('the diff of the newest RED commit: unit tests generated from this BDD description: Given the markers of an item in red review, When the inputs are made, Then the diff of the commit of the newest RED READY marker against its first parent is an input (RCM-01), and no marker, a marker with no sha, an empty diff and a git that fails each give a file with the reason (RCM-02, RCM-03), and the diff between the last two markers is an input, or a file with the reason (RCM-04, RCM-05)', () => {
  it('[RCM-01] the newest marker gives the range of one commit (valid)', async () => {
    const git = fakeGit({ diff: PATCH });
    const found = await inputOf(git, [ready('a'.repeat(40)), ready(SHA)]);
    expect(found).toMatchObject({ name: RED_COMMIT_FILE, text: PATCH });
    expect(git.calls.find((call) => call.method === 'diff')?.args).toStrictEqual([
      '/main',
      `${SHA}^1..${SHA}`,
      false,
    ]);
  });

  it('[RCM-02] no marker and a marker with no sha run no git (invalid)', async () => {
    for (const markers of [[], [ready('')]]) {
      const git = fakeGit({ diff: PATCH });
      expect((await inputOf(git, markers)).text).toMatch(/^none: /u);
      expect(git.calls).toHaveLength(0);
    }
  });

  it('[RCM-03] an empty diff and a failed git give the reason and no failure (exceptional)', async () => {
    expect((await inputOf(fakeGit({ diff: '' }), [ready(SHA)])).text).toContain('changes no file');
    const git = fakeGit({ diff: PATCH });
    git.failNext('diff', 'bad object');
    expect((await inputOf(git, [ready(SHA)])).text).toContain('git cannot read the commit');
  });

  it('[RCM-04] the last two markers of three give the range (valid)', async () => {
    const git = fakeGit({ diff: PATCH });
    const before = 'b'.repeat(40);
    const markers = [ready('a'.repeat(40)), ready(before), ready(SHA)];
    const found = await roundsOf(git, markers);
    expect(found).toMatchObject({ name: RED_ROUNDS_FILE, text: PATCH });
    expect(git.calls.map((call) => call.args)).toStrictEqual([
      ['/main', `${before}..${SHA}`, false],
    ]);
  });

  it('[RCM-05] one round, a marker with no sha, one commit twice, an empty diff and a failed git each give the reason (invalid, exceptional)', async () => {
    const other = ready('a'.repeat(40));
    const quiet = fakeGit({ diff: PATCH });
    expect((await roundsOf(quiet, [])).text).toContain('the first RED round');
    expect((await roundsOf(quiet, [ready(SHA)])).text).toContain('the first RED round');
    expect((await roundsOf(quiet, [ready(''), ready(SHA)])).text).toContain('names no commit');
    expect((await roundsOf(quiet, [ready(SHA), ready(SHA)])).text).toContain('both markers name');
    expect(quiet.calls).toHaveLength(0);
    const empty = await roundsOf(fakeGit({ diff: '' }), [other, ready(SHA)]);
    expect(empty.text).toContain('changes no file');
    const broken = fakeGit({ diff: PATCH });
    broken.failNext('diff', 'bad object');
    expect((await roundsOf(broken, [other, ready(SHA)])).text).toContain('git cannot read');
  });
});
