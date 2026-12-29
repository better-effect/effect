import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { entriesOf } from '@better-effect/zf-gates';
import { attempt, outputPathsOf } from '@better-effect/zf-model';
import type { GeneratorOutput, GeneratorRun, StateError } from '@better-effect/zf-model';
import { settingsOf } from '@better-effect/zf-worktrees';
import type { Held } from './finish-common.ts';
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

function plannedFor(writes: GeneratorOutput, planned: readonly string[]): readonly string[] {
  return planned.filter((file) => isOutput(writes, file));
}

function declared(settingText: string, files: readonly string[]): boolean | undefined {
  const settings = settingsOf(settingText);
  if (settings === undefined) return undefined;
  return files.every((file) =>
    FIRST_NAMES.every((attribute) =>
      settings.some(
        (setting) =>
          setting.path === file &&
          setting.attribute === attribute &&
          setting.value !== 'unspecified' &&
          setting.value !== 'unset',
      ),
    ),
  );
}

export function isFirstRun(a: ActInput, run: GeneratorRun): boolean {
  return (
    run.command[0] === 'pnpm' &&
    run.command[1] === 'nx' &&
    run.command[2] === 'run' &&
    FIRST_TARGET.test(run.command[3] ?? '') &&
    outputList(run.writes).every((output) =>
      (a.order.plannedFiles ?? []).some((file) =>
        output.endsWith('/') ? file.startsWith(output) : file === output,
      ),
    )
  );
}

export type FirstLook =
  | { readonly kind: 'first' }
  | { readonly kind: 'none' }
  | { readonly kind: 'unread' };

export function firstLook(a: ActInput, path: string, run: GeneratorRun): Op<FirstLook> {
  return op('generated-first-look')(async (inner) => {
    if (!isFirstRun(a, run)) return { kind: 'none' };
    const planned = plannedFor(run.writes, a.order.plannedFiles ?? []);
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

function pathsFromStatus(status: readonly string[]): readonly string[] {
  return status.map((line) => line.slice(3));
}

function broken(command: string, why: string): Outcome {
  return { kind: 'broken', notes: [`The director ran \`${command}\`, but ${why}.`] };
}

export function firstMade(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly run: GeneratorRun;
    readonly before: readonly string[];
    readonly batch: boolean;
    readonly make: Op<Made, StateError>;
  },
): Op<Outcome, StateError> {
  return op<{ errors: StateError }>('generated-first-made')(async (inner) => {
    const { path, run, before, batch, make } = input;
    const command = run.command.join(' ');
    const beforeStatus = await inner.use(attempt(literalStatus(a, path)));
    const beforeIndex = await inner.use(attempt(a.d.git.indexEntries(path)));
    if (beforeStatus.kind !== 'ok' || beforeIndex.kind !== 'ok') return FAILED;

    const result = await inner.use(make);
    const afterStatus = await inner.use(attempt(literalStatus(a, path)));
    const afterIndex = await inner.use(attempt(a.d.git.indexEntries(path)));
    if (afterStatus.kind !== 'ok' || afterIndex.kind !== 'ok') return FAILED;

    if (afterIndex.value !== beforeIndex.value) {
      return broken(command, `the index changed from ${beforeIndex.value} to ${afterIndex.value}`);
    }
    const lost = beforeStatus.value.filter((line) => !afterStatus.value.includes(line));
    if (lost.length > 0) {
      return broken(
        command,
        `the earlier status line for ${pathsFromStatus(lost).join(', ')} is gone`,
      );
    }

    const changed = changedBy(beforeStatus.value, afterStatus.value, () => true);
    const changedPaths = [...new Set(changed)];
    const unsafe = changedPaths.filter(unsafePath);
    if (unsafe.length > 0) {
      return broken(command, `it changed unsafe path ${unsafe.join(', ')}`);
    }

    const planned = plannedFor(run.writes, a.order.plannedFiles ?? []);
    const written = changedPaths.filter((file) => isOutput(run.writes, file));
    const extra = changedPaths.filter((file) => !planned.includes(file));
    const missing = planned.filter((file) => !written.includes(file));
    const ok = result.kind === 'ok' && extra.length === 0 && missing.length === 0;
    if (!ok) {
      if (changedPaths.length > 0) {
        const cleaned = await inner.use(
          attempt(heldBack(a, { path, before: beforeStatus.value, written: changedPaths })),
        );
        if (cleaned.kind !== 'ok') return FAILED;
      }
      if (result.kind === 'stuck') return result;
      if (result.kind === 'bad') {
        const extraNote =
          extra.length > 0 ? ` It also wrote unplanned path ${extra.join(', ')}.` : '';
        return noted([], `${result.note}${extraNote}`);
      }
      const why =
        extra.length > 0
          ? `it wrote unplanned path ${extra.join(', ')}`
          : `it did not write ${missing.join(', ')}`;
      return noted([], `The director ran \`${command}\`, but ${why}.`);
    }

    if (!batch && written.length > 0) {
      const staged = await inner.use(attempt(a.d.git.stagePaths(path, written)));
      if (staged.kind !== 'ok') return FAILED;
    }
    return noted(written, undefined);
  });
}
