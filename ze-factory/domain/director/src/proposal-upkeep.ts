import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import { runFilesOf } from '@better-effect/zf-state';
import {
  LINK_ARGS,
  LOCKFILE,
  LOCKFILE_ONLY_ARGS,
  LOCKFILE_STEP_MS,
  METADATA_FILL_ARGS,
  SYNC_ARGS,
  SYNC_STEP_MS,
  checkLock,
  fillMetadata,
  metadataMissing,
  prepareEnv,
  tsconfigPath,
} from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export type Upkeep =
  | { readonly kind: 'done'; readonly files: readonly string[] }
  | { readonly kind: 'refused'; readonly text: string }
  | { readonly kind: 'failed' };

export interface UpkeepInput {
  readonly path: string;
  readonly files: readonly string[];
}

interface LockInput extends UpkeepInput {
  readonly head: string;
}

interface LockTools {
  readonly run: Run;
  readonly fill: () => Op<boolean>;
}

export const NEEDS_PERSON_TEXT =
  'A new external dependency needs a person: remove it from the manifest, or end with outcome blocked.';
const UNFIT_TEXT = `Undo your edit of ${LOCKFILE}, or end with outcome blocked.`;
const DONE: Upkeep = Object.freeze({ kind: 'done', files: Object.freeze([]) });
const FAILED: Upkeep = Object.freeze({ kind: 'failed' });
const NOTE_LINES = 8;
const NOTE_CHARS = 600;
const STATUS_PATH_AT = 3;
const PNPM_PREFIX = 'pnpm-';
const YAML_SUFFIX = '.yaml';
const PACKAGE_FILE = 'package.json';
const PROJECT_FILE = 'project.json';
const PROGRAM = 'pnpm';

type Run = (args: readonly string[], limitMs: number) => Op<Ran>;

export function manifestPath(file: string): boolean {
  const name = path.posix.basename(file);
  if (name === PACKAGE_FILE) return true;
  return (
    file === name && name.startsWith(PNPM_PREFIX) && name.endsWith(YAML_SUFFIX) && name !== LOCKFILE
  );
}

function graphPath(file: string): boolean {
  return manifestPath(file) || path.posix.basename(file) === PROJECT_FILE || tsconfigPath(file);
}

export function printedLines(ran: Ran): string {
  const printed = ran.kind === 'ran' ? `${ran.output.stdout}${ran.output.stderr}` : ran.text;
  return printed
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, NOTE_LINES)
    .join(' | ')
    .slice(0, NOTE_CHARS);
}

export function changedBy(
  before: readonly string[],
  after: readonly string[],
  wanted: (file: string) => boolean,
): readonly string[] {
  return after
    .filter((line) => !before.includes(line))
    .map((line) => line.slice(STATUS_PATH_AT))
    .filter(wanted);
}

export function passed(ran: Ran): boolean {
  return ran.kind === 'ran' && ran.output.code === 0;
}

function runnerOf(a: ActInput, held: Held, cwd: string): Run {
  const { d } = a;
  const slot = held.slot.slot;
  const exec = queuedExec(
    d.gating.queue,
    { kind: 'upkeep', slot, issue: held.run.issue, cancelled: () => d.stopped(slot) },
    d.exec,
  );
  return (args, limitMs) =>
    ranOf(
      exec({
        command: PROGRAM,
        args,
        cwd,
        env: prepareEnv(d.mainClone, d.commands.cacheFolder),
        timeout: limitMs,
      }),
    );
}

function refusal(what: string, ran: Ran, advice: string): Upkeep {
  return { kind: 'refused', text: `${what}. It printed: ${printedLines(ran)}. ${advice}` };
}

function fillerOf(a: ActInput, held: Held): LockTools['fill'] {
  return () =>
    op('upkeep-metadata-fill')(async (inner) => {
      const privateDir = a.d.privateDirOf?.(held.run.runId);
      if (privateDir === undefined) return false;
      const run = (folder: string): Op<Ran> =>
        runnerOf(a, held, folder)(METADATA_FILL_ARGS, LOCKFILE_STEP_MS);
      const files = runFilesOf(a.d.files);
      return inner.use(fillMetadata({ git: a.d.git, files, privateDir, run }));
    });
}

function updatedLock(tools: LockTools): Op<Ran> {
  return op('upkeep-updated-lock')(async (inner) => {
    const first = await inner.use(tools.run(LOCKFILE_ONLY_ARGS, LOCKFILE_STEP_MS));
    if (!metadataMissing(first)) return first;
    if (!(await inner.use(tools.fill()))) return first;
    return inner.use(tools.run(LOCKFILE_ONLY_ARGS, LOCKFILE_STEP_MS));
  });
}

function listedStep(a: ActInput, input: LockInput): Op<Upkeep> {
  return op('upkeep-listed')(async (inner) => {
    const { git, files } = a.d;
    const place = { git, files: runFilesOf(files), worktree: input.path, head: input.head };
    const check = await inner.use(checkLock(place));
    if (check.kind === 'listed') return DONE;
    if (check.kind === 'unread') return FAILED;
    const text =
      check.kind === 'unlisted'
        ? `${LOCKFILE} holds packages that neither the branch head nor origin/main holds: ${check.text}. ${NEEDS_PERSON_TEXT}`
        : `The director cannot read a lockfile: ${check.text} is in a form that pnpm does not write. ${UNFIT_TEXT}`;
    return { kind: 'refused', text };
  });
}

interface Watched {
  readonly path: string;
  readonly command: Op<Ran>;
  readonly wanted: (file: string) => boolean;
  readonly refused: (ran: Ran) => Upkeep;
}

type Seen =
  | { readonly kind: 'stop'; readonly upkeep: Upkeep }
  | { readonly kind: 'ran'; readonly changed: readonly string[] };

function watchedRun(a: ActInput, watched: Watched): Op<Seen> {
  return op('upkeep-watched-run')(async (inner) => {
    const { git } = a.d;
    const { path: cwd, command, wanted, refused } = watched;
    const before = await inner.use(attempt(git.status(cwd)));
    if (before.kind !== 'ok') return { kind: 'stop', upkeep: FAILED };
    const ran = await inner.use(command);
    if (!passed(ran)) return { kind: 'stop', upkeep: refused(ran) };
    const after = await inner.use(attempt(git.status(cwd)));
    if (after.kind !== 'ok') return { kind: 'stop', upkeep: FAILED };
    return { kind: 'ran', changed: changedBy(before.value, after.value, wanted) };
  });
}

function lockfileStep(a: ActInput, input: LockInput, tools: LockTools): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('upkeep-lockfile')(async (inner) => {
    const { git } = a.d;
    const what = `The director could not update ${LOCKFILE} for your change with pnpm ${LOCKFILE_ONLY_ARGS.join(' ')}`;
    const updated = await inner.use(
      watchedRun(a, {
        path: input.path,
        command: updatedLock(tools),
        wanted: (file) => file === LOCKFILE,
        refused: (ran) => refusal(what, ran, NEEDS_PERSON_TEXT),
      }),
    );
    if (updated.kind === 'stop') return updated.upkeep;
    const { changed } = updated;
    const listed = await inner.use(listedStep(a, input));
    if (listed.kind !== 'done') {
      if (changed.length > 0) await inner.use(attempt(git.restoreUnstaged(input.path, changed)));
      return listed;
    }
    if (changed.length === 0) return DONE;
    const staged = await inner.use(attempt(git.stagePaths(input.path, changed)));
    if (staged.kind !== 'ok') return FAILED;
    const linked = await inner.use(tools.run(LINK_ARGS, LOCKFILE_STEP_MS));
    if (passed(linked)) return { kind: 'done', files: changed };
    const unlinked = `The director could not link the workspace packages of your change with pnpm ${LINK_ARGS.join(' ')}`;
    return refusal(unlinked, linked, NEEDS_PERSON_TEXT);
  });
}

function syncStep(a: ActInput, input: UpkeepInput, run: Run): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('upkeep-sync')(async (inner) => {
    const { git } = a.d;
    const what = `The director's pnpm ${SYNC_ARGS.join(' ')} failed for your change`;
    const advice =
      'Fix the project.json, package.json or tsconfig files that it names, or end with outcome blocked.';
    const synced = await inner.use(
      watchedRun(a, {
        path: input.path,
        command: run(SYNC_ARGS, SYNC_STEP_MS),
        wanted: tsconfigPath,
        refused: (ran) => refusal(what, ran, advice),
      }),
    );
    if (synced.kind === 'stop') return synced.upkeep;
    const { changed } = synced;
    if (changed.length === 0) return DONE;
    const staged = await inner.use(attempt(git.stagePaths(input.path, changed)));
    return staged.kind === 'ok' ? { kind: 'done', files: changed } : FAILED;
  });
}

function lockedStep(a: ActInput, input: LockInput, tools: LockTools): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('upkeep-locked')(async (inner) => {
    if (input.files.some(manifestPath)) return inner.use(lockfileStep(a, input, tools));
    return input.files.includes(LOCKFILE) ? inner.use(listedStep(a, input)) : DONE;
  });
}

export function workspaceUpkeep(a: ActInput, held: Held, input: LockInput): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('workspace-upkeep')(async (inner) => {
    const run = runnerOf(a, held, input.path);
    const locked = await inner.use(lockedStep(a, input, { run, fill: fillerOf(a, held) }));
    if (locked.kind !== 'done' || !input.files.some(graphPath)) return locked;
    const synced = await inner.use(syncStep(a, input, run));
    return synced.kind === 'done'
      ? { kind: 'done', files: [...locked.files, ...synced.files] }
      : synced;
  });
}
