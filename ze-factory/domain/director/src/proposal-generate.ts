import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { attempt, generatorRunsForTasks, generatorRunsOf } from '@better-effect/zf-model';
import type { GeneratorRun, GitError, StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { isOutput, knownRun, madeRun, treeSeen } from './generate-memory.ts';
import type { SeenTree } from './generate-memory.ts';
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

interface OneResult {
  readonly note: string | undefined;
  readonly settled: boolean;
}

const MAX_EXIT = 127;
const FAILED: { readonly kind: 'failed' } = Object.freeze({ kind: 'failed' });

function generated(a: ActInput, held: Held, path: string, run: GeneratorRun): Op<OneResult> {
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
    if (passed(ran)) return { note: undefined, settled: true };
    const why = printedLines(ran);
    d.log.event({
      slot,
      runId: held.run.runId,
      event: 'generate-failed',
      detail: { command: run.command.join(' '), why },
    });
    const { code } = ran.kind === 'ran' ? ran.output : { code: undefined };
    return {
      note: `The director ran \`${run.command.join(' ')}\` and it failed, so it did not write ${run.writes} again. It printed: ${why}`,
      settled: code !== undefined && code > 0 && code <= MAX_EXIT,
    };
  });
}

export interface GenerateInput extends UpkeepInput {
  readonly failedTasks?: readonly string[];
  readonly fresh?: boolean;
}

function runsOf(a: ActInput, input: GenerateInput): Op<readonly GeneratorRun[]> {
  return op('generator-runs')(async (inner) => {
    const runs: GeneratorRun[] = [];
    const generators = a.d.generators ?? [];
    const wanted = [
      ...generatorRunsOf(generators, input.files),
      ...generatorRunsForTasks(generators, input.failedTasks ?? []),
    ];
    for (const run of wanted) {
      if (await inner.use(a.d.exists(`${input.path}/${run.writes}`))) runs.push(run);
    }
    return runs;
  });
}

type Settled =
  | { readonly kind: 'settled'; readonly written: readonly string[] }
  | { readonly kind: 'failed' };

const SAME: Settled = Object.freeze({ kind: 'settled', written: Object.freeze([]) });
const UNTRACKED = '?? ';

interface OneRun {
  readonly path: string;
  readonly writes: string;
  readonly before: readonly string[];
  readonly ok: boolean;
}

function broughtBack(
  a: ActInput,
  path: string,
  changed: readonly string[],
  status: readonly string[],
): Op<void, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('generated-brought-back')(async (inner) => {
    const { git, files } = a.d;
    const added = changed.filter((file) => status.includes(`${UNTRACKED}${file}`));
    const edited = changed.filter((file) => !added.includes(file));
    if (edited.length > 0) await inner.use(git.restoreUnstaged(path, edited));
    for (const file of added) await inner.use(files.remove(`${path}/${file}`));
  });
}

function settledOutput(a: ActInput, input: OneRun): Op<Settled> {
  return op('generated-output')(async (inner) => {
    const { git } = a.d;
    const { path, writes, before, ok } = input;
    const after = await inner.use(attempt(git.status(path)));
    if (after.kind !== 'ok') return FAILED;
    const changed = changedBy(before, after.value, (file) => isOutput(writes, file));
    if (changed.length === 0) return SAME;
    const done = await inner.use(
      attempt(ok ? git.stagePaths(path, changed) : broughtBack(a, path, changed, after.value)),
    );
    if (done.kind !== 'ok') return FAILED;
    return ok ? { kind: 'settled', written: changed } : SAME;
  });
}

interface Known {
  readonly note: string | undefined;
}

interface Place {
  readonly path: string;
  readonly run: GeneratorRun;
  readonly later: readonly string[];
}

function knownNote(
  a: ActInput,
  held: Held,
  place: Place,
  tree: SeenTree | undefined,
): Known | undefined {
  const memory = a.d.gating.generated;
  const { runId: runID } = held.run;
  const { run } = place;
  if (memory === undefined || tree === undefined) return undefined;
  const known = knownRun(memory, { runID, run, tree });
  if (known === undefined) return undefined;
  a.d.log.event({
    slot: held.slot.slot,
    runId: runID,
    event: 'generate-reused',
    detail: { command: known.command, failed: known.note !== undefined },
  });
  return { note: known.note };
}

function rememberRun(
  a: ActInput,
  held: Held,
  place: Place,
  input: { readonly before: SeenTree | undefined; readonly note: string | undefined },
): Op<void> {
  return op('generate-remember')(async (inner) => {
    const memory = a.d.gating.generated;
    const { before, note } = input;
    if (memory === undefined || before === undefined) return;
    const after = await inner.use(treeSeen(a, place.path));
    if (after === undefined) return;
    const { run, later } = place;
    const made = madeRun({ runID: held.run.runId, run, later, before, after, note });
    if (made !== undefined) memory.save(made);
  });
}

const BRANCH_RANGE = 'origin/main...HEAD';

export function changedOnBranch(
  a: ActInput,
  path: string,
  files: readonly string[],
): Op<readonly string[]> {
  return op('changed-on-branch')(async (inner) => {
    const found = await inner.use(attempt(a.d.git.diff(path, BRANCH_RANGE, true)));
    const committed = found.kind === 'ok' ? found.value.split('\n') : [];
    return [...new Set([...files, ...committed.filter((file) => file !== '')])];
  });
}

type Outcome =
  | { readonly kind: 'done'; readonly written: readonly string[]; readonly note?: string }
  | { readonly kind: 'failed' };

function noted(written: readonly string[], note: string | undefined): Outcome {
  return { kind: 'done', written, ...(note === undefined ? {} : { note }) };
}

function madeOnce(
  a: ActInput,
  held: Held,
  place: Place,
  input: { readonly before: readonly string[]; readonly fresh: boolean },
): Op<Outcome> {
  return op('generated-once')(async (inner) => {
    const { path, run } = place;
    const tree = a.d.gating.generated && (await inner.use(treeSeen(a, path)));
    const known = input.fresh ? undefined : knownNote(a, held, place, tree);
    if (known !== undefined) return noted([], known.note);
    const { note, settled } = await inner.use(generated(a, held, path, run));
    const one = { path, writes: run.writes, before: input.before, ok: note === undefined };
    const output = await inner.use(settledOutput(a, one));
    if (output.kind === 'failed') return FAILED;
    if (settled) await inner.use(rememberRun(a, held, place, { before: tree, note }));
    return noted(output.written, note);
  });
}

export function regenerated(a: ActInput, held: Held, input: GenerateInput): Op<Regenerated> {
  return op('regenerated')(async (inner) => {
    const { d } = a;
    const { path, fresh = false } = input;
    const runs = await inner.use(runsOf(a, input));
    if (runs.length === 0) return { kind: 'done', written: [], notes: [] };
    const status = await inner.use(attempt(d.git.status(path)));
    if (status.kind !== 'ok') return FAILED;
    const written: string[] = [];
    const notes: string[] = [];
    for (const [at, run] of runs.entries()) {
      if (d.stopped(held.slot.slot)) break;
      const place = { path, run, later: runs.slice(at).map((each) => each.writes) };
      const one = await inner.use(madeOnce(a, held, place, { before: status.value, fresh }));
      if (one.kind === 'failed') return FAILED;
      written.push(...one.written);
      if (one.note !== undefined) notes.push(one.note);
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
