import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { SAMPLE_SLOT, sampleOrder } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import type { ActInput } from '../src/finish-stage.ts';
import { regenerated } from '../src/proposal-generate.ts';
import { finishBench, WORKTREE } from '../src/testkit/finish-bench.ts';

const SOURCE = 'packages/lint/src/a.ts';
const GUIDE = 'docs/guide.md';
const SUMMARY = 'docs/guide.txt';
const COMMAND = ['pnpm', 'run', 'gen:guide'];
const MAIN_RANGE = 'HEAD...origin/main';
const FAULTS = {
  retryWaitsSeconds: [],
  requeues: 0,
  requeueSeconds: 60,
  generateTries: 0,
  keepMainOutputs: true,
};

async function made(own: { readonly guide: string; readonly summary: string }) {
  const bench = finishBench({
    state: 'green',
    git: { files: { [`origin/main:${GUIDE}`]: 'main', [`origin/main:${SUMMARY}`]: 'main' } },
    rules: [{ match: COMMAND }],
    texts: { [`${WORKTREE}/${GUIDE}`]: own.guide, [`${WORKTREE}/${SUMMARY}`]: own.summary },
  });
  const diff: GitPort['diff'] = (_cwd, range) => async () =>
    Promise.resolve(ok(range === MAIN_RANGE ? `${GUIDE}\n${SUMMARY}` : SOURCE));
  const deps = {
    ...bench.deps,
    git: { ...bench.deps.git, diff },
    faults: FAULTS,
    generators: [{ when: '^packages/lint/src/', writes: [GUIDE, SUMMARY], command: COMMAND }],
    exists: () => async () => Promise.resolve(ok(true)),
  };
  const held = heldOf(deps, SAMPLE_SLOT) ?? panic(new Error('the bench holds no run'));
  const a: ActInput = {
    d: deps,
    r: { slot: SAMPLE_SLOT, from: 'result', stopping: 'none' },
    order: sampleOrder(),
    result: bench.input.result,
  };
  const ended = await run(regenerated(a, held, { path: WORKTREE, files: [SOURCE] }));
  return {
    notes: ended.kind === 'ok' && ended.value.kind === 'done' ? ended.value.notes : [],
    ran: bench.exec.calls.some((call) => call.args.includes('gen:guide')),
    events: bench.log.events.filter((event) => event.event === 'generate-held'),
  };
}

describe('a generator with two outputs after a change of main: Given main changed both outputs and the branch has not merged it, When the director writes the generated files again, Then one output with the text of main holds the command (GMT-08), and the command runs when neither has that text (GMT-09)', () => {
  it('[GMT-08] the command does not run when either output holds the text of main, and the note and the event name that output (valid)', async () => {
    const cases = [
      { own: { guide: 'main', summary: 'branch' }, file: GUIDE },
      { own: { guide: 'branch', summary: 'main' }, file: SUMMARY },
    ];
    for (const { own, file } of cases) {
      const { ran, notes, events } = await made(own);
      expect(ran).toBe(false);
      expect(notes.join(' ')).toContain(`${file} holds the text of main`);
      expect(events.map((event) => event.detail)).toStrictEqual([
        { command: COMMAND.join(' '), file },
      ]);
    }
  });

  it('[GMT-09] the command runs when neither output holds the text of main (invalid)', async () => {
    expect((await made({ guide: 'branch', summary: 'branch' })).ran).toBe(true);
  });
});
