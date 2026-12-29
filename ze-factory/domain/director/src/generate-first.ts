import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { entriesOf } from '@better-effect/zf-gates';
import { attempt, outputPathsOf } from '@better-effect/zf-model';
import type { GeneratorOutput, GeneratorRun, StateError } from '@better-effect/zf-model';
import { settingsOf } from '@better-effect/zf-worktrees';
import type { ActInput } from './finish-stage.ts';
import { isOutput } from './generate-memory.ts';
import { heldBack, literalStatus } from './generate-output.ts';
import { changedBy } from './proposal-upkeep.ts';
import { unsafePath } from './proposal-common.ts';

export type Made =
  | { readonly kind: 'ok' }
  | { readonly kind: 'bad'; readonly note: string; readonly settled: boolean }
  | { readonly kind: 'stuck'; readonly cause: string };

export type Outcome =
  | { readonly kind: 'done'; readonly written: readonly string[]; readonly note?: string }
  | { readonly kind: 'failed' }
  | { readonly kind: 'stuck'; readonly cause: string }
  | { readonly kind: 'broken'; readonly notes: readonly string[] };

export function noted(written: readonly string[], note: string | undefined): Outcome {
  return { kind: 'done', written, ...(note === undefined ? {} : { note }) };
}

const FIRST_NAMES = Object.freeze(['linguist-generated', 'generator', 'gate']);
const FIRST_TARGET: Readonly<RegExp> = Object.freeze(/^[^:\s]+:[^\s]+$/u);
const FAILED: Outcome = Object.freeze({ kind: 'failed' });

function outputList(writes: GeneratorOutput): readonly string[] {
  return outputPathsOf(writes);
}

export function folderExists(
  a: ActInput,
  path: string,
  folders: readonly string[],
): Op<boolean | undefined> {
  return op('generated-folder-exists')(async (inner) => {
    const listed = await inner.use(attempt(a.d.git.indexEntries(path)));
    if (listed.kind !== 'ok') return undefined;
    if (listed.value === '') return false;
    if (!listed.value.endsWith('\0')) return undefined;
    const entries = entriesOf(listed.value);
    if (entries === undefined) return undefined;
    for (const entry of entries) {
      if (!entry.line.startsWith('100')) continue;
      if (!folders.some((folder) => entry.file.startsWith(folder))) continue;
      if (await inner.use(a.d.exists(`${path}/${entry.file}`))) return true;
    }
    return false;
  });
}

export function oneExists(
  a: ActInput,
  path: string,
  writes: GeneratorOutput,
): Op<boolean | undefined> {
  return op('generated-output-exists')(async (inner) => {
    const outputs = outputList(writes);
    const folders = outputs.filter((output) => output.endsWith('/'));
    for (const output of outputs) {
      if (output.endsWith('/')) continue;
      if (await inner.use(a.d.exists(`${path}/${output}`))) return true;
    }
    if (folders.length === 0) return false;
    return inner.use(folderExists(a, path, folders));
  });
}

const GENERATED_VALUES: readonly string[] = Object.freeze(['true', 'set']);
const NO_NAME_VALUES: readonly string[] = Object.freeze(['', 'set', 'unset', 'unspecified']);
const SHOWN_PATHS = 10;

function plannedFor(a: ActInput, writes: GeneratorOutput): readonly string[] {
  const planned = new Set(a.order.plannedFiles);
  return [...planned].filter((file) => !unsafePath(file) && isOutput(writes, file));
}

function declares(attribute: string, value: string): boolean {
  return attribute === 'linguist-generated'
    ? GENERATED_VALUES.includes(value)
    : !NO_NAME_VALUES.includes(value);
}

function declared(settingText: string, files: readonly string[]): boolean | undefined {
  const settings = settingText.endsWith('\0') ? settingsOf(settingText) : undefined;
  if (settings?.length !== files.length * FIRST_NAMES.length) return undefined;
  const values = new Map(settings.map((each) => [`${each.path}\0${each.attribute}`, each.value]));
  const answers = files.flatMap((file) =>
    FIRST_NAMES.map((attribute) => ({ attribute, value: values.get(`${file}\0${attribute}`) })),
  );
  if (answers.some(({ value }) => value === undefined)) return undefined;
  return answers.every(({ attribute, value }) => declares(attribute, value ?? ''));
}

export function isFirstRun(a: ActInput, run: GeneratorRun): boolean {
  return (
    run.command[0] === 'pnpm' &&
    run.command[1] === 'nx' &&
    run.command[2] === 'run' &&
    FIRST_TARGET.test(run.command[3] ?? '') &&
    outputList(run.writes).every((output) => listedSafely(output, plannedFor(a, run.writes)))
  );
}

function listedSafely(output: string, planned: readonly string[]): boolean {
  const folder = output.endsWith('/');
  if (unsafePath(folder ? output.slice(0, -1) : output)) return false;
  return planned.some((file) => (folder ? file.startsWith(output) : file === output));
}

export type FirstLook =
  | { readonly kind: 'first' }
  | { readonly kind: 'none' }
  | { readonly kind: 'unread' };

export function firstLook(a: ActInput, path: string, run: GeneratorRun): Op<FirstLook> {
  return op('generated-first-look')(async (inner) => {
    if (!isFirstRun(a, run)) return { kind: 'none' };
    const planned = plannedFor(a, run.writes);
    if (planned.length === 0) return { kind: 'none' };
    if (a.order.state !== 'red') return { kind: 'first' };

    const red = new Set(a.order.redFiles ?? []);
    const ask = planned.filter((file) => !red.has(file));
    if (ask.length === 0) return { kind: 'first' };
    const attributes = await inner.use(
      attempt(a.d.git.checkAttributes(path, ask, 'origin/main', FIRST_NAMES)),
    );
    if (attributes.kind !== 'ok') return { kind: 'unread' };
    const allowed = declared(attributes.value, ask);
    if (allowed === undefined) return { kind: 'unread' };
    return allowed ? { kind: 'first' } : { kind: 'none' };
  });
}

interface Snapshot {
  readonly status: readonly string[];
  readonly index: string;
}

function snapshotOf(a: ActInput, path: string): Op<Snapshot | undefined> {
  return op('generated-first-snapshot')(async (inner) => {
    const status = await inner.use(attempt(literalStatus(a, path)));
    const index = await inner.use(attempt(a.d.git.indexEntries(path)));
    if (status.kind !== 'ok' || index.kind !== 'ok') return undefined;
    return { status: status.value, index: index.value };
  });
}

function pathsFromStatus(status: readonly string[]): readonly string[] {
  return status.map((line) => line.slice(3));
}

function broken(command: string, why: string): Outcome {
  return { kind: 'broken', notes: [`The director ran \`${command}\`, but ${why}.`] };
}

function recordsOnlyIn(text: string, other: string): readonly string[] {
  const known = new Set(other.split('\0'));
  return text.split('\0').filter((record) => !known.has(record));
}

function indexChange(before: string, after: string): string {
  const records = [...recordsOnlyIn(before, after), ...recordsOnlyIn(after, before)];
  const tabbed = records.filter((record) => record.includes('\t'));
  const paths = [...new Set(tabbed.map((record) => record.slice(record.indexOf('\t') + 1)))];
  if (paths.length === 0) return 'the index changed';
  const shown = paths.slice(0, SHOWN_PATHS).map((each) => JSON.stringify(each));
  const rest = paths.length - SHOWN_PATHS;
  const more = rest > 0 ? ` and ${String(rest)} more` : '';
  return `the index changed for ${shown.join(', ')}${more}`;
}

function safetyProblem(command: string, before: Snapshot, after: Snapshot): Outcome | undefined {
  if (after.index !== before.index) {
    return broken(command, indexChange(before.index, after.index));
  }
  const lost = before.status.filter((line) => !after.status.includes(line));
  if (lost.length > 0) {
    return broken(
      command,
      `the earlier status line for ${pathsFromStatus(lost).join(', ')} is gone`,
    );
  }
  const changed = changedBy(before.status, after.status, () => true);
  const unsafe = [...new Set(changed)].filter(unsafePath);
  return unsafe.length > 0
    ? broken(command, `it changed unsafe path ${unsafe.join(', ')}`)
    : undefined;
}

function outputResult(
  a: ActInput,
  run: GeneratorRun,
  changed: readonly string[],
  result: Made,
): {
  readonly written: readonly string[];
  readonly extra: readonly string[];
  readonly missing: readonly string[];
  readonly ok: boolean;
} {
  const planned = plannedFor(a, run.writes);
  const written = changed.filter((file) => isOutput(run.writes, file));
  const extra = changed.filter((file) => !planned.includes(file));
  const missing = planned.filter((file) => !written.includes(file));
  return {
    written,
    extra,
    missing,
    ok: result.kind === 'ok' && extra.length === 0 && missing.length === 0,
  };
}

function mismatchNote(
  command: string,
  extra: readonly string[],
  missing: readonly string[],
): string {
  const why = [
    ...(extra.length > 0 ? [`it wrote unplanned path ${extra.join(', ')}`] : []),
    ...(missing.length > 0 ? [`it did not write ${missing.join(', ')}`] : []),
  ];
  return `The director ran \`${command}\`, but ${why.join(' and ')}.`;
}

function outputFailureNote(
  result: Made,
  command: string,
  extra: readonly string[],
  missing: readonly string[],
): string {
  if (result.kind !== 'bad') return mismatchNote(command, extra, missing);
  if (extra.length === 0) return result.note;
  return `${result.note} It also wrote unplanned path ${extra.join(', ')}.`;
}

function takeBackFirstOutput(
  a: ActInput,
  path: string,
  before: Snapshot,
  changed: readonly string[],
  result: Made,
  command: string,
  extra: readonly string[],
  missing: readonly string[],
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-first-take-back')(async (inner) => {
    if (changed.length > 0) {
      const cleaned = await inner.use(
        attempt(heldBack(a, { path, before: before.status, written: changed })),
      );
      if (cleaned.kind !== 'ok') return FAILED;
    }
    if (result.kind === 'stuck') return result;
    return noted([], outputFailureNote(result, command, extra, missing));
  });
}

function stageFirstOutput(
  a: ActInput,
  path: string,
  found: ReturnType<typeof outputResult>,
  batch: boolean,
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-first-stage')(async (inner) => {
    if (!batch && found.written.length > 0) {
      const staged = await inner.use(attempt(a.d.git.stagePaths(path, found.written)));
      if (staged.kind !== 'ok') return FAILED;
    }
    return noted(found.written, undefined);
  });
}

function firstOutputResult(
  a: ActInput,
  path: string,
  run: GeneratorRun,
  before: Snapshot,
  changed: readonly string[],
  result: Made,
  command: string,
  batch: boolean,
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-first-output')(async (inner) => {
    const found = outputResult(a, run, changed, result);
    if (found.ok) return inner.use(stageFirstOutput(a, path, found, batch));
    return inner.use(
      takeBackFirstOutput(a, path, before, changed, result, command, found.extra, found.missing),
    );
  });
}

export function firstMade(
  a: ActInput,
  input: {
    readonly path: string;
    readonly run: GeneratorRun;
    readonly batch: boolean;
    readonly make: Op<Made, StateError>;
    readonly slot: string;
  },
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-first-made')(async (inner) => {
    const { path, run, batch, make, slot } = input;
    const command = run.command.join(' ');
    const before = await inner.use(snapshotOf(a, path));
    if (before === undefined) return FAILED;
    const result = await inner.use(make);
    if (a.d.stopped(slot)) return FAILED;
    const after = await inner.use(snapshotOf(a, path));
    if (after === undefined) return FAILED;
    const problem = safetyProblem(command, before, after);
    if (problem !== undefined) return problem;
    const changedPaths = [...new Set(changedBy(before.status, after.status, () => true))];
    return inner.use(firstOutputResult(a, path, run, before, changedPaths, result, command, batch));
  });
}
