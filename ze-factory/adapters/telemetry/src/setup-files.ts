import path from 'node:path';
import { op, panic, yieldNow } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import {
  executableState,
  fileState,
  parseSettings,
  readText,
  writeText,
} from './airlocks/setup-system.ts';
import type { SetupError } from './errors.ts';
import { PRIVATE_FILE } from './setup-context.ts';
import type { Paths, Setup } from './setup-context.ts';
import { priorOf } from './setup-merges.ts';
import type { Doc, Prior } from './setup-merges.ts';
import { fileIs, holds, valueOf } from './setup-probes.ts';

const TRAILING_NEWLINES: Readonly<RegExp> = Object.freeze(/\n+$/);

export type DocChange = (doc: Doc, prior: Prior) => void;

export function linesOf(text: string): readonly string[] {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

export function sameText(left: string, right: string): boolean {
  return left.replace(TRAILING_NEWLINES, '') === right.replace(TRAILING_NEWLINES, '');
}

export function trimmed(text: string): string {
  return text.replace(TRAILING_NEWLINES, '');
}

export function step<A>(result: SyncResult<A, SetupError>): Op<A, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-step')(async (ctx) => {
    await ctx.sleep(0);
    if (result.kind === 'defect') return panic(result.defect);
    return result.kind === 'ok' ? result.value : ctx.fail(result.error);
  });
}

function stampOf(now: number): string {
  const at = new Date(now);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${String(at.getFullYear())}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}

function backupName(setup: Setup, file: string): string {
  const prefix = `${setup.paths.home}/`;
  const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
  return (relative.startsWith('.') ? relative.slice(1) : relative).replaceAll('/', '__');
}

function backupText(setup: Setup, file: string, text: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-backup')(async (ctx) => {
    const name = path.join(setup.paths.backups, backupName(setup, file));
    if (!fileIs(fileState(`${name}.orig`), 'file'))
      await ctx.use(step(writeText(`${name}.orig`, text)));
    await ctx.use(step(writeText(`${name}.${stampOf(setup.now)}`, text)));
  });
}

export function writeIfChanged(
  setup: Setup,
  file: string,
  content: string,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-write')(async (ctx) => {
    const current = valueOf(readText(file));
    if (current !== undefined && sameText(current, content)) return;
    if (current !== undefined) await ctx.use(backupText(setup, file, current));
    await ctx.use(step(writeText(file, `${trimmed(content)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

export function readDoc(file: string): Op<Doc, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-doc')(async (ctx) =>
    ctx.use(step(parseSettings(file, valueOf(readText(file))))),
  );
}

function readPrior(setup: Setup): Op<Prior, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-prior')(async (ctx) => {
    const doc = await ctx.use(readDoc(setup.paths.prior));
    return priorOf(doc);
  });
}

export function mergeFile(
  setup: Setup,
  file: string,
  change: DocChange,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-merge')(async (ctx) => {
    const text = valueOf(readText(file));
    const doc = await ctx.use(step(parseSettings(file, text)));
    const prior = await ctx.use(readPrior(setup));
    const docBefore = JSON.stringify(doc);
    const priorBefore = JSON.stringify(prior);
    change(doc, prior);
    if (JSON.stringify(prior) !== priorBefore)
      await ctx.use(
        step(
          writeText(setup.paths.prior, `${JSON.stringify(prior, undefined, 2)}\n`, PRIVATE_FILE),
        ),
      );
    if (JSON.stringify(doc) === docBefore) return;
    if (text !== undefined && text !== '') await ctx.use(backupText(setup, file, text));
    await ctx.use(step(writeText(file, `${JSON.stringify(doc, undefined, 2)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

export function mergeIfPresent(
  setup: Setup,
  file: string,
  change: DocChange,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-merge-present')(async (ctx) => {
    if (fileIs(fileState(file), 'file')) await ctx.use(mergeFile(setup, file, change, what));
  });
}

export function hasTool(paths: Paths, name: string, folder: string): Op<boolean> {
  return op(`setup-otel-has-${name}`)(async ({ signal }) => {
    await yieldNow();
    return (
      !signal.aborted &&
      (paths.searchPath
        .split(path.delimiter)
        .some((entry) => entry !== '' && holds(executableState(path.join(entry, name)))) ||
        fileIs(fileState(folder), 'folder'))
    );
  });
}
