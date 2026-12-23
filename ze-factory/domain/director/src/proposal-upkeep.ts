import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { queuedExec } from '@better-effect/zf-heavy-queue';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import {
  LINK_ARGS,
  LOCKFILE,
  LOCKFILE_ONLY_ARGS,
  LOCKFILE_STEP_MS,
  prepareEnv,
} from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
import type { ActInput } from './finish-stage.ts';

export type Upkeep =
  | { readonly kind: 'done' }
  | { readonly kind: 'refused'; readonly text: string }
  | { readonly kind: 'failed' };

export interface UpkeepInput {
  readonly path: string;
  readonly files: readonly string[];
}

export const SYNC_ARGS: readonly string[] = Object.freeze(['nx', 'sync']);
export const SYNC_STEP_MS = 5 * 60_000;
export const NEEDS_PERSON_TEXT =
  'A new external dependency needs a person: remove it from the manifest, or end with outcome blocked.';
const DONE: Upkeep = Object.freeze({ kind: 'done' });
const FAILED: Upkeep = Object.freeze({ kind: 'failed' });
const NOTE_LINES = 8;
const NOTE_CHARS = 600;
const STATUS_PATH_AT = 3;
const PNPM_PREFIX = 'pnpm-';
const YAML_SUFFIX = '.yaml';
const PACKAGE_FILE = 'package.json';
const PROJECT_FILE = 'project.json';
const TSCONFIG_PREFIX = 'tsconfig';
const JSON_SUFFIX = '.json';
const PROGRAM = 'pnpm';

type Run = (args: readonly string[], limitMs: number) => Op<Ran>;

export function manifestPath(file: string): boolean {
  const name = path.posix.basename(file);
  if (name === PACKAGE_FILE) return true;
  return (
    file === name && name.startsWith(PNPM_PREFIX) && name.endsWith(YAML_SUFFIX) && name !== LOCKFILE
  );
}

export function tsconfigPath(file: string): boolean {
  const name = path.posix.basename(file);
  return name.startsWith(TSCONFIG_PREFIX) && name.endsWith(JSON_SUFFIX);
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

function passed(ran: Ran): boolean {
  return ran.kind === 'ran' && ran.output.code === 0;
}

function runnerOf(a: ActInput, held: Held, input: UpkeepInput): Run {
  const { d } = a;
  const slot = held.slot.slot;
  const exec = queuedExec(
    d.gating.queue,
    { kind: 'prepare', slot, issue: held.run.issue, cancelled: () => d.stopped(slot) },
    d.exec,
  );
  return (args, limitMs) =>
    ranOf(
      exec({
        command: PROGRAM,
        args,
        cwd: input.path,
        env: prepareEnv(d.mainClone, d.commands.cacheFolder),
        timeout: limitMs,
      }),
    );
}

function refusal(what: string, ran: Ran, advice: string): Upkeep {
  return { kind: 'refused', text: `${what}. It printed: ${printedLines(ran)}. ${advice}` };
}

function lockfileStep(a: ActInput, input: UpkeepInput, run: Run): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('upkeep-lockfile')(async (inner) => {
    const { git } = a.d;
    const before = await inner.use(attempt(git.status(input.path)));
    if (before.kind !== 'ok') return FAILED;
    const fixed = await inner.use(run(LOCKFILE_ONLY_ARGS, LOCKFILE_STEP_MS));
    if (!passed(fixed)) {
      const what = `The director could not update ${LOCKFILE} for your change with pnpm ${LOCKFILE_ONLY_ARGS.join(' ')}`;
      return refusal(what, fixed, NEEDS_PERSON_TEXT);
    }
    const after = await inner.use(attempt(git.status(input.path)));
    if (after.kind !== 'ok') return FAILED;
    const changed = changedBy(before.value, after.value, (file) => file === LOCKFILE);
    if (changed.length === 0) return DONE;
    const staged = await inner.use(attempt(git.stagePaths(input.path, changed)));
    if (staged.kind !== 'ok') return FAILED;
    const linked = await inner.use(run(LINK_ARGS, LOCKFILE_STEP_MS));
    if (passed(linked)) return DONE;
    const what = `The director could not link the workspace packages of your change with pnpm ${LINK_ARGS.join(' ')}`;
    return refusal(what, linked, NEEDS_PERSON_TEXT);
  });
}

function syncStep(a: ActInput, input: UpkeepInput, run: Run): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('upkeep-sync')(async (inner) => {
    const { git } = a.d;
    const before = await inner.use(attempt(git.status(input.path)));
    if (before.kind !== 'ok') return FAILED;
    const synced = await inner.use(run(SYNC_ARGS, SYNC_STEP_MS));
    if (!passed(synced)) {
      const what = `The director's pnpm ${SYNC_ARGS.join(' ')} failed for your change`;
      const advice =
        'Fix the project.json, package.json or tsconfig files that it names, or end with outcome blocked.';
      return refusal(what, synced, advice);
    }
    const after = await inner.use(attempt(git.status(input.path)));
    if (after.kind !== 'ok') return FAILED;
    const changed = changedBy(before.value, after.value, tsconfigPath);
    if (changed.length === 0) return DONE;
    const staged = await inner.use(attempt(git.stagePaths(input.path, changed)));
    return staged.kind === 'ok' ? DONE : FAILED;
  });
}

export function workspaceUpkeep(
  a: ActInput,
  held: Held,
  input: UpkeepInput,
): Op<Upkeep, StateError> {
  return op<{ errors: StateError }>('workspace-upkeep')(async (inner) => {
    if (!input.files.some(graphPath)) return DONE;
    const run = runnerOf(a, held, input);
    if (input.files.some(manifestPath)) {
      const locked = await inner.use(lockfileStep(a, input, run));
      if (locked.kind !== 'done') return locked;
    }
    return inner.use(syncStep(a, input, run));
  });
}
