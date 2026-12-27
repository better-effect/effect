import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { unreachable } from '@better-effect/core';
import type { GitPort } from '@better-effect/zf-ports';
import { sampleConfig } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { NEWER_CODE_LINE, STAYS_LINE } from '../src/main-install.ts';
import { nextStep } from '../src/supervisor.ts';
import { GO_PROMPT } from '../src/summary.ts';
import { CONFIG_FILE, filesOf, REPLIES, started, STUB_RUN } from './support/start-rig.ts';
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

describe('self update end to end: unit tests generated from this BDD description: Given a runner that stands on old code and a main branch that holds newer agent-director files, When the start moves the clone at go, Then the start ends with code 75 so that the supervisor starts it again after 2 seconds, the restart finds the clone current, asks nothing and goes, and a run pinned with --base-ref or a start with no newer file goes on at once; When a restart finds newer files on main, Then it keeps its code and leaves them to the checked self-update, and a stop word that came between two children is still there', () => {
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

  it('[ADSU-09] a run pinned with --base-ref goes on at once even when the move changes self paths (invalid)', async () => {
    const pinned = await started([...STUB_RUN, '--base-ref', 'origin/main'], [...REPLIES, 'go'], {
      files: filesOf(),
      world: BEHIND,
      git: changing(['ze-factory/apps/cli/src/main.ts']),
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

  it('[ADSU-42] a restart never moves to newer runner code that no dry start checked, so a clone that went back to a good commit stays there; with the drain setting it moves as before (valid, invalid)', async () => {
    const git = changing(['ze-factory/apps/cli/src/main.ts']);
    const first = await started(STUB_RUN, [...REPLIES, 'go'], { files: filesOf() });
    await run(first.files.state.unlock());
    const stays = await started(STUB_RUN, [], {
      files: first.files,
      restart: 2,
      world: BEHIND,
      git,
    });
    expect(codeOf(stays)).toBe('go');
    expect(stays.prompter.said).toContain(STAYS_LINE);
    expect(stays.w.git.calls.some((call) => call.method === 'standOn')).toBe(false);
    const config = sampleConfig();
    const drains = { ...config, base: { ...config.base, selfUpdateStop: 'drain' } };
    const files = filesOf({ [CONFIG_FILE]: JSON.stringify(drains) });
    const asked = await started(STUB_RUN, [...REPLIES, 'go'], { files });
    await run(asked.files.state.unlock());
    const moves = await started(STUB_RUN, [], { files, restart: 2, world: BEHIND, git });
    expect(codeOf(moves)).toBe(75);
  });

  it('[ADSU-43] a stop word that came while the clone moved between two children is kept by the restart, and a first start removes an old one (valid, exceptional)', async () => {
    const files = filesOf();
    await run(files.stop.write('drain flag\n'));
    await started(STUB_RUN, [...REPLIES, 'go'], { files });
    expect(await run(files.stop.read())).toStrictEqual(ok(undefined));
    await run(files.state.unlock());
    await run(files.stop.write('drain flag\n'));
    await started(STUB_RUN, [], { files, restart: 1 });
    expect(await run(files.stop.read())).toStrictEqual(ok('drain flag\n'));
  });
});
