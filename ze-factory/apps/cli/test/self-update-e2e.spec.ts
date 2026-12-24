import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { unreachable } from '@better-effect/core';
import type { GitPort } from '@better-effect/zf-ports';
import type { FakeGit } from '@better-effect/zf-testkit';
import { NEWER_CODE_LINE } from '../src/main-install.ts';
import { nextStep } from '../src/supervisor.ts';
import { GO_PROMPT } from '../src/summary.ts';
import { filesOf, REPLIES, started, STUB_RUN } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const BEHIND = { head: 'c'.repeat(40) };

function changing(paths: readonly string[]): (base: FakeGit) => GitPort {
  return (base) => ({
    ...base,
    changedFiles: () => async () => Promise.resolve(ok(paths)),
  });
}

function codeOf(found: Started): number | string {
  if (found.result.kind !== 'ok') return unreachable(`expected an end, got ${found.result.kind}`);
  const end = found.result.value;
  return end.kind === 'done' ? end.code : end.kind;
}

describe('self update end to end: unit tests generated from this BDD description: Given a runner that stands on old code and a main branch that holds newer agent-director files, When the start moves the clone at go, Then the start ends with code 75 so that the supervisor starts it again after 2 seconds, the restart finds the clone current, asks nothing and goes, a run pinned with --base-ref ends with 75 the same way, and a start with no newer file goes on at once', () => {
  it('[ADSU-08] the move at go that changes self paths ends with 75, then the restart asks nothing and goes (valid)', async () => {
    const first = await started(STUB_RUN, [...REPLIES, 'go'], {
      files: filesOf(),
      world: BEHIND,
      git: changing(['ze-factory/apps/cli/src/main.ts']),
    });
    expect(codeOf(first)).toBe(75);
    expect(first.prompter.said).toContain(NEWER_CODE_LINE);
    const step = nextStep(
      { code: 75, signal: null, livedMs: 90_000 },
      { restart: 0, personStopped: false, backoffMs: 5000 },
    );
    expect(step).toStrictEqual({ kind: 'restart', waitMs: 2000, backoffMs: 5000 });
    await run(first.files.state.unlock());
    const again = await started(STUB_RUN, [], {
      files: first.files,
      restart: 1,
      git: changing(['ze-factory/apps/cli/src/main.ts']),
    });
    expect(codeOf(again)).toBe('go');
    expect(again.prompter.asked).toStrictEqual([]);
    expect(again.prompter.said).not.toContain(GO_PROMPT);
  });

  it('[ADSU-09] [regression] a run pinned with --base-ref whose move at go changes self paths ends with 75 too, because the code in memory is older than the files, and the restart goes (valid)', async () => {
    const pinned = await started([...STUB_RUN, '--base-ref', 'origin/main'], [...REPLIES, 'go'], {
      files: filesOf(),
      world: BEHIND,
      git: changing(['ze-factory/apps/cli/src/main.ts']),
    });
    expect(codeOf(pinned)).toBe(75);
    expect(pinned.prompter.said).toContain(NEWER_CODE_LINE);
    await run(pinned.files.state.unlock());
    const again = await started([...STUB_RUN, '--base-ref', 'origin/main'], [], {
      files: pinned.files,
      restart: 1,
      git: changing(['ze-factory/apps/cli/src/main.ts']),
    });
    expect(codeOf(again)).toBe('go');
    expect(again.prompter.asked).toStrictEqual([]);
  });

  it('[ADSU-11] a run pinned with --base-ref whose move changes no watched path goes on at once (invalid)', async () => {
    const pinned = await started([...STUB_RUN, '--base-ref', 'origin/main'], [...REPLIES, 'go'], {
      files: filesOf(),
      world: BEHIND,
      git: changing([]),
    });
    expect(codeOf(pinned)).toBe('go');
    expect(pinned.prompter.said).not.toContain(NEWER_CODE_LINE);
  });

  it('[ADSU-10] a move that changes no watched path goes on at once (exceptional)', async () => {
    const plain = await started(STUB_RUN, [...REPLIES, 'go'], {
      files: filesOf(),
      world: BEHIND,
      git: changing([]),
    });
    expect(codeOf(plain)).toBe('go');
  });
});
