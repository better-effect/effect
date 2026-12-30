import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import { SAMPLE_SLOT, sampleOrder } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import type { ActInput } from '../src/finish-stage.ts';
import { GENERATOR_STUCK, faultLines, stuckStep } from '../src/generate-failures.ts';
import { memoryGenerated } from '../src/generate-memory.ts';
import { regenerated } from '../src/proposal-generate.ts';
import type { Regenerated } from '../src/proposal-generate.ts';
import { finishBench, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench } from '../src/testkit/finish-bench.ts';

const SOURCE = 'packages/lint/src/core-callee.ts';
const REPORT = 'packages/lint/etc/lint.api.md';
const COMMAND = ['pnpm', 'nx', 'run', 'lint:api-report-write'];
const FAULT =
  'Warning: dist/kit/core-callee.d.ts:4:1 - (ae-undocumented) Missing documentation for "CoreCallee".';
const HEAD_LINES = [
  'NX   Running target api-report-write for project lint and 4 tasks it depends on:',
  '✔  nx run kernel:typecheck  [local cache]',
  '> nx run lint:build',
  '> rslib build',
  'Rslib v1.0.7',
];
const ENTRIES = [SOURCE, REPORT].map((file) => `100644 ${'a'.repeat(40)} 0\t${file}\0`).join('');
const FAULTS = Object.freeze({
  retryWaitsSeconds: Object.freeze([]),
  requeues: 0,
  requeueSeconds: 60,
  generateTries: 3,
});

interface Rig {
  readonly bench: FinishBench;
  readonly hashes: Record<string, string>;
  readonly once: (fresh?: boolean) => Promise<Regenerated>;
  readonly runs: () => number;
}

function rig(outputs: ExecRule['outputs'], tries = 3, memory = false): Rig {
  const hashes: Record<string, string> = { [SOURCE]: 'one', [REPORT]: 'r1' };
  const bench = finishBench({
    state: 'green',
    git: { diff: `${SOURCE}\n${REPORT}\n`, hashes },
    rules: [{ match: COMMAND, outputs: outputs ?? [] }],
    texts: { [`${WORKTREE}/node_modules/.modules.yaml`]: 'layout: a' },
  });
  const deps = {
    ...bench.deps,
    faults: { ...FAULTS, generateTries: tries },
    generators: [{ when: '^packages/lint/src/', writes: REPORT, command: COMMAND }],
    exists: () => async () => Promise.resolve(ok(true)),
    ...(memory
      ? {
          gating: { ...bench.deps.gating, generated: memoryGenerated() },
          git: {
            ...bench.deps.git,
            indexEntries: () => async () => Promise.resolve(ok(ENTRIES)),
          },
        }
      : {}),
  };
  const once = async (fresh = false): Promise<Regenerated> => {
    const held = heldOf(deps, SAMPLE_SLOT);
    if (held === undefined) return panic('the bench holds no run');
    const a: ActInput = {
      d: deps,
      r: { slot: SAMPLE_SLOT, from: 'result', stopping: 'none' },
      order: sampleOrder(),
      result: bench.input.result,
    };
    const made = await run(regenerated(a, held, { path: WORKTREE, files: [SOURCE], fresh }));
    if (made.kind !== 'ok') return panic(`regenerated ${made.kind}`);
    return made.value;
  };
  const runs = (): number =>
    bench.exec.calls.filter((call) => call.args.includes('lint:api-report-write')).length;
  return { bench, hashes, once, runs };
}

const BAD = { code: 1, stdout: [...HEAD_LINES, FAULT, 'Failed tasks:', '- lint:x'].join('\n') };
const notesOf = (made: Regenerated): string => (made.kind === 'done' ? made.notes.join(' ') : '');

describe('a generator that keeps failing: unit tests generated from this BDD description: Given a config with faults.generateTries 3, When a generator fails, Then the text holds the lines of the fault and not the headlines (GMM-01), the same files give the stored text with no run and no count (GMM-02), only a real run counts, so a session that asks for a new run gets the last chance after the second failure and the end as stuck after the third, also when the files changed in between and came back (GMM-03, GMM-04), another content or another text starts the count again (GMM-05), a generator that ran out of time is never counted (GMM-06), with the count off each round runs the command as before (GMM-07), and with the pass memory of the gates on, a failure that it knows still counts and ends as stuck, a success that it knows is reused, and only with the count off the known failure comes back with no count (GMM-08), and a command that was cut is run again (GMM-09), and the lines that fail the command hide the warnings (GMM-10)', () => {
  it('[GMM-01] the text has the fault and no headline, and a text with no fault gives its last lines (valid)', () => {
    const output = { ...BAD, stderr: '' };
    expect(faultLines({ kind: 'ran', output })).toBe(FAULT);
    const plain = Array.from({ length: 12 }, (_none, at) => `line ${String(at)}`).join('\n');
    const last = faultLines({ kind: 'ran', output: { code: 1, stdout: plain, stderr: '' } });
    expect(last.startsWith('line 4 | ')).toBe(true);
    expect(last.endsWith('line 11')).toBe(true);
    expect(faultLines({ kind: 'error', text: 'spawn failed' })).toBe('spawn failed');
  });

  it('[GMM-10] a line that fails the command comes before the warnings of files that the branch did not touch, also when the warnings are many, and with only warnings they are shown (valid, invalid)', () => {
    const old = Array.from(
      { length: 40 },
      (_none, at) => `warning: dist/old.d.ts:${String(at)}: ae-undocumented Missing documentation`,
    );
    const own = 'dist/presets.d.ts:3: ae-undocumented Missing documentation for "Preset".';
    const tail = 'Warning: command "node api-report.ts lint --write" exited with non-zero status';
    const textOf = (lines: readonly string[]): string =>
      faultLines({ kind: 'ran', output: { code: 1, stdout: lines.join('\n'), stderr: '' } });
    expect(textOf([...old, own, tail])).toBe(own);
    expect(textOf([...old, tail]).startsWith('warning: dist/old.d.ts:0')).toBe(true);
  });

  it('[GMM-02] the same files give the stored text with no run and no count, however often the session sends them (valid)', async () => {
    const { bench, once, runs } = rig([BAD]);
    const first = notesOf(await once());
    expect(first).toContain('Missing documentation for "CoreCallee"');
    expect(first).not.toContain('The next failure');
    for (let at = 0; at < 4; at += 1) {
      const again = notesOf(await once());
      expect(again).toContain('Missing documentation for "CoreCallee"');
      expect(again).toContain('the command did not run again');
      expect(again).not.toContain('The next failure');
    }
    expect(runs()).toBe(1);
    expect(heldOf(bench.deps, SAMPLE_SLOT)?.run.generateFailures).toMatchObject([{ count: 1 }]);
  });

  it('[GMM-03] a change that asks for a new run runs the command each time: the second failure names the last chance, the third ends as stuck, and the step ends the run as blocked with the worktree kept (exceptional)', async () => {
    const { once, runs } = rig([BAD]);
    await once();
    expect(notesOf(await once(true))).toContain(
      'The next failure with the same files ends the run as blocked',
    );
    const third = await once(true);
    expect(runs()).toBe(3);
    expect(third).toMatchObject({ kind: 'stuck' });
    const cause = third.kind === 'stuck' ? third.cause : '';
    expect(cause.startsWith(GENERATOR_STUCK)).toBe(true);
    expect(cause).toContain('failed 3 times');
    expect(cause).toContain('Missing documentation');
    expect(stuckStep(cause)).toMatchObject({
      ending: { outcome: 'blocked', releaseReason: 'blocked', cause, keepWorktree: true },
    });
  });

  it('[GMM-04] a tree that changes and comes back keeps its count, and the output of the generator is no part of the tree (exceptional)', async () => {
    const { hashes, once, runs } = rig([BAD, {}, BAD]);
    await once();
    hashes[SOURCE] = 'two';
    expect(await once()).toMatchObject({ kind: 'done', notes: [] });
    hashes[SOURCE] = 'one';
    hashes[REPORT] = 'r2';
    expect(notesOf(await once())).toContain('the command did not run again');
    expect(runs()).toBe(2);
    expect(notesOf(await once(true))).toContain('The next failure');
    expect(await once(true)).toMatchObject({ kind: 'stuck' });
  });

  it('[GMM-09] a stored failure with an exit code that is no answer of the command, such as a kill, is run again (invalid)', async () => {
    const { once, runs } = rig([{ code: 137, stderr: 'error: the build was cut' }]);
    await once();
    expect(notesOf(await once())).toContain('The next failure');
    expect(runs()).toBe(2);
  });

  it('[GMM-05] a changed source runs the command again with a new count (invalid)', async () => {
    const { hashes, once, runs } = rig([BAD]);
    for (const content of ['one', 'two', 'three', 'four']) {
      hashes[SOURCE] = content;
      expect(notesOf(await once())).not.toContain('The next failure');
    }
    expect(runs()).toBe(4);
  });

  it('[GMM-06] a generator that a fault of the host stopped is run again and never counted (invalid)', async () => {
    const { once, runs } = rig([{ code: 1, stderr: 'spawn EAGAIN' }]);
    for (let at = 0; at < 4; at += 1) expect(await once()).toMatchObject({ kind: 'done' });
    expect(runs()).toBe(4);
  });

  it('[GMM-07] with the count off the command runs in each round (valid)', async () => {
    const { once, runs } = rig([BAD], 0);
    for (let at = 0; at < 4; at += 1) expect(await once()).toMatchObject({ kind: 'done' });
    expect(runs()).toBe(4);
  });

  it('[GMM-08] the pass memory of the gates does not hide a failure from the count, and it still spares a known success (exceptional)', async () => {
    const counted = rig([BAD], 3, true);
    expect(await counted.once()).toMatchObject({ kind: 'done' });
    expect(notesOf(await counted.once(true))).toContain('The next failure');
    expect(await counted.once(true)).toMatchObject({ kind: 'stuck' });
    expect(counted.runs()).toBe(3);
    const good = rig([{}], 3, true);
    for (let at = 0; at < 3; at += 1) expect(await good.once()).toMatchObject({ notes: [] });
    expect(good.runs()).toBe(1);
    const uncounted = rig([BAD], 0, true);
    for (let at = 0; at < 4; at += 1) {
      expect(await uncounted.once()).toMatchObject({ kind: 'done' });
    }
    expect(uncounted.runs()).toBe(1);
    expect(uncounted.bench.log.events.at(-1)).toMatchObject({
      event: 'generate-reused',
      detail: { failed: true },
    });
  });
});
