import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { attempt, generatorRunsOf } from '@better-effect/zf-model';
import type { GeneratorRun } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { changedBy, passed, printedLines } from './proposal-upkeep.ts';
import type { UpkeepInput } from './proposal-upkeep.ts';

export const GENERATE_STEP_MS = 300_000;

export type Regenerated =
  | {
      readonly kind: 'done';
      readonly written: readonly string[];
      readonly notes: readonly string[];
    }
  | { readonly kind: 'failed' };

const FAILED: Regenerated = Object.freeze({ kind: 'failed' });

function generated(
  a: ActInput,
  held: Held,
  path: string,
  run: GeneratorRun,
): Op<string | undefined> {
  return op('generate-one')(async (inner) => {
    const { d } = a;
    const { slot } = held.slot;
    const exec = queuedExec(
      d.gating.queue,
      { kind: 'prepare', slot, issue: held.run.issue, cancelled: () => d.stopped(slot) },
      d.exec,
    );
    const [command = '', ...args] = run.command;
    const ran = await inner.use(
      ranOf(
        exec({
          command,
          args,
          cwd: path,
          env: prepareEnv(d.mainClone, d.commands.cacheFolder),
          timeout: GENERATE_STEP_MS,
        }),
      ),
    );
    if (passed(ran)) return undefined;
    const why = printedLines(ran);
    d.log.event({
      slot,
      runId: held.run.runId,
      event: 'generate-failed',
      detail: { command: run.command.join(' '), why },
    });
    return `The director ran \`${run.command.join(' ')}\` and it failed, so it did not write ${run.writes} again. It printed: ${why}`;
  });
}

function runsOf(a: ActInput, input: UpkeepInput): Op<readonly GeneratorRun[]> {
  return op('generator-runs')(async (inner) => {
    const runs: GeneratorRun[] = [];
    for (const run of generatorRunsOf(a.d.generators ?? [], input.files)) {
      if (await inner.use(a.d.exists(`${input.path}/${run.writes}`))) runs.push(run);
    }
    return runs;
  });
}

type Settled = 'written' | 'same' | 'failed';

interface OneRun {
  readonly path: string;
  readonly writes: string;
  readonly before: readonly string[];
  readonly ok: boolean;
}

function settledOutput(a: ActInput, input: OneRun): Op<Settled> {
  return op('generated-output')(async (inner) => {
    const { git } = a.d;
    const { path, writes, before, ok } = input;
    const after = await inner.use(attempt(git.status(path)));
    if (after.kind !== 'ok') return 'failed';
    const changed = changedBy(before, after.value, (file) => file === writes);
    if (changed.length === 0) return 'same';
    const done = await inner.use(
      attempt(ok ? git.stagePaths(path, changed) : git.restoreUnstaged(path, changed)),
    );
    if (done.kind !== 'ok') return 'failed';
    return ok ? 'written' : 'same';
  });
}

export function regenerated(a: ActInput, held: Held, input: UpkeepInput): Op<Regenerated> {
  return op('regenerated')(async (inner) => {
    const { d } = a;
    const { path } = input;
    const runs = await inner.use(runsOf(a, input));
    if (runs.length === 0) return { kind: 'done', written: [], notes: [] };
    const before = await inner.use(attempt(d.git.status(path)));
    if (before.kind !== 'ok') return FAILED;
    const written: string[] = [];
    const notes: string[] = [];
    for (const run of runs) {
      if (d.stopped(held.slot.slot)) break;
      const note = await inner.use(generated(a, held, path, run));
      const { writes } = run;
      const output = await inner.use(
        settledOutput(a, { path, writes, before: before.value, ok: note === undefined }),
      );
      if (output === 'failed') return FAILED;
      if (output === 'written') written.push(writes);
      if (note !== undefined) notes.push(note);
    }
    if (written.length > 0) {
      d.log.event({
        slot: held.slot.slot,
        runId: held.run.runId,
        event: 'generated',
        detail: { files: written },
      });
    }
    return { kind: 'done', written, notes };
  });
}
