import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import {
  attempt,
  generatorRunsForTasks,
  generatorRunsOf,
  isHostFault,
  outputPathsOf,
} from '@better-effect/zf-model';
import type { GeneratorOutput, GeneratorRun, GitError, StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { prepareEnv } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';
import { isOutput, knownRun, madeRun, treeSeen } from './generate-memory.ts';
import type { SeenTree } from './generate-memory.ts';
import {
  GENERATOR_STUCK,
  faultLines,
  knownFailure,
  noteFailure,
  sourceTreeOf,
} from './generate-failures.ts';
import type { SourceTree } from './generate-failures.ts';
import { gitPathsOf, runsWithoutMainText } from './generate-main-text.ts';
import { heldBack } from './generate-output.ts';
import { changedBy, passed } from './proposal-upkeep.ts';
import type { UpkeepInput } from './proposal-upkeep.ts';

export const GENERATE_STEP_MS = 300_000;

export type Regenerated =
  | {
      readonly kind: 'done';
      readonly written: readonly string[];
      readonly notes: readonly string[];
    }
  | { readonly kind: 'failed' }
  | { readonly kind: 'stuck'; readonly cause: string }
  | { readonly kind: 'broken'; readonly notes: readonly string[] };

const MAX_EXIT = 127;
const FAILED: { readonly kind: 'failed' } = Object.freeze({ kind: 'failed' });

interface OneGenerator {
  readonly path: string;
  readonly run: GeneratorRun;
  readonly source: SourceTree | undefined;
  readonly fresh: boolean;
}

type Made =
  | { readonly kind: 'ok' }
  | { readonly kind: 'bad'; readonly note: string; readonly settled: boolean }
  | { readonly kind: 'stuck'; readonly cause: string };

interface Failure {
  readonly ran: boolean;
  readonly why: string;
  readonly settled: boolean;
}

const MADE: Made = Object.freeze({ kind: 'ok' });
const NO_END: Readonly<RegExp> = Object.freeze(/: no end after \d+ ms/u);
const SAME_FILES =
  'The files are the same as at that failure, so the command did not run again. Change a source file that the text names, or send `change` to run it again.';
const LAST_CHANCE =
  'The same command printed the same text for the same files before. Change a source file that the text names. When you cannot, end with `blocked` and give this text. The next failure with the same files ends the run as blocked.';

function isLate(why: string): boolean {
  return isHostFault(why) || NO_END.test(why);
}

function sparedRun(a: ActInput, held: Held, one: OneGenerator): Failure | undefined {
  const { run, source, fresh } = one;
  const command = run.command.join(' ');
  const known = fresh ? undefined : knownFailure(a, held, command, source);
  if (known?.settled !== true || known.base !== source?.base) return undefined;
  const detail = { command, why: known.why, failures: known.count };
  const about = { slot: held.slot.slot, runId: held.run.runId };
  a.d.log.event({ ...about, event: 'generate-skipped', detail });
  return { ran: false, why: known.why, settled: false };
}

function failureOf(a: ActInput, held: Held, one: OneGenerator): Op<Failure | undefined> {
  return op('generate-failure')(async (inner) => {
    const { d } = a;
    const { slot } = held.slot;
    const { path, run } = one;
    const line = run.command.join(' ');
    const about = { slot, runId: held.run.runId };
    const spared = sparedRun(a, held, one);
    if (spared !== undefined) return spared;
    const exec = queuedExec(
      d.gating.queue,
      { kind: 'upkeep', slot, issue: held.run.issue, cancelled: () => d.stopped(slot) },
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
    const why = faultLines(ran);
    d.log.event({ ...about, event: 'generate-failed', detail: { command: line, why } });
    const { code } = ran.kind === 'ran' ? ran.output : { code: undefined };
    return { ran: true, why, settled: code !== undefined && code > 0 && code <= MAX_EXIT };
  });
}

function generated(a: ActInput, held: Held, one: OneGenerator): Op<Made, StateError> {
  return op<{ errors: StateError }>('generate-one')(async (inner) => {
    const { d } = a;
    const { run, source } = one;
    const failure = await inner.use(failureOf(a, held, one));
    if (failure === undefined) return MADE;
    const { ran, why, settled } = failure;
    const command = run.command.join(' ');
    const note = `The director ran \`${command}\` and it failed, so it did not write ${outputPathsOf(run.writes).join(' and ')} again. It printed: ${why}`;
    if (!ran) return { kind: 'bad', note: `${note} ${SAME_FILES}`, settled };
    if (source === undefined || isLate(why) || d.stopped(held.slot.slot))
      return { kind: 'bad', note, settled };
    const count = await inner.use(noteFailure(a, held, { ...source, command, why, settled }));
    if (count < (d.faults?.generateTries ?? 0)) {
      return { kind: 'bad', note: count > 1 ? `${note} ${LAST_CHANCE}` : note, settled };
    }
    const cause = `${GENERATOR_STUCK}\`${command}\` failed ${String(count)} times with the same text for the same files: ${why}`;
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'generate-stuck',
      detail: { command, failures: count, why },
    });
    return { kind: 'stuck', cause };
  });
}

export interface GenerateInput extends UpkeepInput {
  readonly batch?: boolean;
  readonly failedTasks?: readonly string[];
  readonly fresh?: boolean;
  readonly beside?: Op<void>;
}

function oneExists(a: ActInput, path: string, outputs: readonly string[]): Op<boolean> {
  return op('output-exists')(async (inner) => {
    for (const output of outputs) {
      if (await inner.use(a.d.exists(`${path}/${output}`))) return true;
    }
    return false;
  });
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
      if (await inner.use(oneExists(a, input.path, outputPathsOf(run.writes)))) runs.push(run);
    }
    return runs;
  });
}

type Settled =
  | { readonly kind: 'settled'; readonly written: readonly string[] }
  | { readonly kind: 'failed' };

const SAME: Settled = Object.freeze({ kind: 'settled', written: Object.freeze([]) });
const UNTRACKED = '?? ';
const FOLDER_LINE: Readonly<RegExp> = Object.freeze(/^\?\? (.+)\/$/u);

interface OneRun {
  readonly path: string;
  readonly writes: GeneratorOutput;
  readonly before: readonly string[];
  readonly ok: boolean;
}

function folderOf(line: string): string | undefined {
  return FOLDER_LINE.exec(line)?.[1];
}

function filesIn(folder: string, found: readonly { readonly path: string }[]): readonly string[] {
  const prefix = `${folder}/`;
  return found
    .filter((entry) => entry.path.startsWith(prefix) && !entry.path.endsWith('/'))
    .map((entry) => `${UNTRACKED}${entry.path}`);
}

function withFolderFiles(
  lines: readonly string[],
  found: readonly { readonly path: string }[],
): readonly string[] {
  return lines.flatMap((line) => {
    const folder = folderOf(line);
    return folder === undefined ? [line] : filesIn(folder, found);
  });
}

function openedStatus(
  a: ActInput,
  path: string,
  lines: readonly string[],
): Op<readonly string[] | undefined> {
  return op('generated-files')(async (inner) => {
    if (!lines.some((line) => folderOf(line) !== undefined)) return lines;
    const listed = await inner.use(attempt(a.d.git.changedPaths(path)));
    return listed.kind === 'ok' ? [...new Set(withFolderFiles(lines, listed.value))] : undefined;
  });
}

function statusBefore(a: ActInput, path: string): Op<readonly string[] | undefined> {
  return op('generated-before')(async (inner) => {
    const status = await inner.use(attempt(a.d.git.status(path)));
    return status.kind === 'ok' ? inner.use(openedStatus(a, path, status.value)) : undefined;
  });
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
    const read = await inner.use(attempt(git.status(path)));
    if (read.kind !== 'ok') return FAILED;
    const after = await inner.use(openedStatus(a, path, read.value));
    if (after === undefined) return FAILED;
    const changed = changedBy(before, after, (file) => isOutput(writes, file));
    if (changed.length === 0) return SAME;
    const done = await inner.use(
      attempt(ok ? git.stagePaths(path, changed) : broughtBack(a, path, changed, after)),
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
  readonly source: SourceTree | undefined;
}

function countsFailures(a: ActInput): boolean {
  return (a.d.faults?.generateTries ?? 0) > 0;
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
  if (known === undefined || (known.note !== undefined && countsFailures(a))) return undefined;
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
    const committed = found.kind === 'ok' ? gitPathsOf(found.value) : [];
    return [...new Set([...files, ...committed])];
  });
}

function sourcesFor(
  a: ActInput,
  input: GenerateInput,
  runs: readonly GeneratorRun[],
): Op<SourceTree | undefined> {
  return op('generator-sources')(async (inner) => {
    if (!countsFailures(a)) return undefined;
    const files = await inner.use(changedOnBranch(a, input.path, input.files));
    const outputs = [...generatorRunsOf(a.d.generators ?? [], files), ...runs];
    const sources = files.filter((file) => !outputs.some((run) => isOutput(run.writes, file)));
    return inner.use(sourceTreeOf(a, input.path, sources));
  });
}

type Outcome =
  | { readonly kind: 'done'; readonly written: readonly string[]; readonly note?: string }
  | { readonly kind: 'failed' }
  | { readonly kind: 'stuck'; readonly cause: string };

function noted(written: readonly string[], note: string | undefined): Outcome {
  return { kind: 'done', written, ...(note === undefined ? {} : { note }) };
}

function madeOnce(
  a: ActInput,
  held: Held,
  place: Place,
  input: {
    readonly before: readonly string[];
    readonly fresh: boolean;
    readonly batch: boolean;
  },
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-once')(async (inner) => {
    const { path, run, source } = place;
    const tree = a.d.gating.generated && (await inner.use(treeSeen(a, path)));
    const known = input.fresh ? undefined : knownNote(a, held, place, tree);
    if (known !== undefined) return noted([], known.note);
    const made = await inner.use(generated(a, held, { path, run, source, fresh: input.fresh }));
    const { before, batch } = input;
    const one = { path, writes: run.writes, before, ok: made.kind === 'ok', batch };
    const output = await inner.use(settledOutput(a, one));
    if (output.kind === 'failed') return FAILED;
    if (made.kind === 'stuck') return made;
    const { note, settled } = made.kind === 'ok' ? { note: undefined, settled: true } : made;
    if (settled) await inner.use(rememberRun(a, held, place, { before: tree, note }));
    return noted(output.written, note);
  });
}

interface AllMade {
  readonly written: readonly string[];
  readonly notes: readonly string[];
  readonly broken: boolean;
  readonly end?: Exclude<Outcome, { readonly kind: 'done' }>;
}

function madeAll(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly runs: readonly GeneratorRun[];
    readonly source: SourceTree | undefined;
    readonly before: readonly string[];
    readonly fresh: boolean;
    readonly batch: boolean;
  },
): Op<AllMade, StateError> {
  return op<{ errors: StateError }>('generated-all')(async (inner) => {
    const { path, runs, source, before, fresh, batch } = input;
    const written: string[] = [];
    const notes: string[] = [];
    for (const [at, run] of runs.entries()) {
      if (a.d.stopped(held.slot.slot)) return { written, notes, broken: true };
      const place = { path, run, later: runs.slice(at).map((each) => each.writes), source };
      const one = await inner.use(madeOnce(a, held, place, { before, fresh, batch }));
      if (one.kind !== 'done') return { written, notes, broken: true, end: one };
      written.push(...one.written);
      if (one.note !== undefined) notes.push(one.note);
    }
    return { written, notes, broken: notes.length > 0 };
  });
}

interface BatchWork {
  readonly path: string;
  readonly before: readonly string[];
  readonly batch: boolean;
}

function wholeBatch(a: ActInput, work: BatchWork, all: AllMade): Op<Regenerated> {
  return op('generated-batch')(async (inner) => {
    const { path, before } = work;
    const { written, notes, broken, end } = all;
    if (written.length > 0) {
      const done = await inner.use(
        attempt(
          broken ? heldBack(a, { path, before, written }) : a.d.git.stagePaths(path, written),
        ),
      );
      if (done.kind !== 'ok') return FAILED;
    }
    if (end !== undefined) return end;
    return broken ? { kind: 'broken', notes } : { kind: 'done', written, notes };
  });
}

function settledAll(a: ActInput, work: BatchWork, all: AllMade): Op<Regenerated> {
  return op('generated-settled')(async (inner) => {
    if (work.batch) return inner.use(wholeBatch(a, work, all));
    return all.end ?? { kind: 'done', written: all.written, notes: all.notes };
  });
}

export function regenerated(
  a: ActInput,
  held: Held,
  input: GenerateInput,
): Op<Regenerated, StateError> {
  return op<{ errors: StateError }>('regenerated')(async (inner) => {
    const { d } = a;
    const { path, fresh = false, batch = false } = input;
    const wanted = await inner.use(runsOf(a, input));
    const kept = await inner.use(runsWithoutMainText(a, held, { path, runs: wanted }));
    const { runs } = kept;
    if (runs.length === 0) return { kind: 'done', written: [], notes: kept.notes };
    const before = await inner.use(statusBefore(a, path));
    if (before === undefined) return FAILED;
    if (input.beside !== undefined) await inner.use(input.beside);
    const source = await inner.use(sourcesFor(a, input, runs));
    const written: string[] = [];
    const notes = [...kept.notes];
    for (const [at, run] of runs.entries()) {
      if (d.stopped(held.slot.slot)) break;
      const later = runs.slice(at).flatMap((each) => outputPathsOf(each.writes));
      const place = { path, run, later, source };
      const one = await inner.use(madeOnce(a, held, place, { before, fresh }));
      if (one.kind !== 'done') return one;
      written.push(...one.written);
      if (one.note !== undefined) notes.push(one.note);
    }
    if (written.length > 0) {
      d.log.event({
        slot: held.slot.slot,
        runId: held.run.runId,
        event: 'generated',
        detail: { files: made.written },
      });
    }
    return made;
  });
}
