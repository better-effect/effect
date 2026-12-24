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

function generated(a: ActInput, held: Held, path: string, run: GeneratorRun): Op<void> {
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
    if (passed(ran)) return;
    d.log.event({
      slot,
      runId: held.run.runId,
      event: 'generate-failed',
      detail: { command: run.command.join(' '), why: printedLines(ran) },
    });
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

export function regenerated(a: ActInput, held: Held, input: UpkeepInput): Op<boolean> {
  return op('regenerated')(async (inner) => {
    const { d } = a;
    const { path } = input;
    const runs = await inner.use(runsOf(a, input));
    if (runs.length === 0) return true;
    const before = await inner.use(attempt(d.git.status(path)));
    if (before.kind !== 'ok') return false;
    for (const run of runs) {
      if (d.stopped(held.slot.slot)) break;
      await inner.use(generated(a, held, path, run));
    }
    const after = await inner.use(attempt(d.git.status(path)));
    if (after.kind !== 'ok') return false;
    const written = runs.map((run) => run.writes);
    const changed = changedBy(before.value, after.value, (file) => written.includes(file));
    if (changed.length === 0) return true;
    const staged = await inner.use(attempt(d.git.stagePaths(path, changed)));
    if (staged.kind !== 'ok') return false;
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'generated',
      detail: { files: changed },
    });
    return true;
  });
}
