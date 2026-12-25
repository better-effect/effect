import path from 'node:path';
import { ok, op, panic, yieldNow } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { SetupError } from './errors.ts';
import { isFileLink, realPathOr } from './session-files.ts';
import { createdNames, forgetCreated, markCreated, priorOf, wasCreated } from './setup-merges.ts';
import type { Doc, Prior } from './setup-merges.ts';
import { PRIVATE_FILE } from './target.ts';
import type { Answer, FileState, OtelSetup, OtelTarget, SetupSystem } from './target.ts';

const TRAILING_NEWLINES: Readonly<RegExp> = Object.freeze(/\n+$/);

export type DocChange = (doc: Doc, prior: Prior) => void;

export function fileIs(found: Answer<FileState>, state: FileState): boolean {
  return found.kind === 'ok' && found.value === state;
}

export function stillThere(system: SetupSystem, targets: readonly string[]): readonly string[] {
  return targets.filter((target) => !fileIs(system.fileState(target), 'missing'));
}

export function holds(found: Answer<boolean>): boolean {
  return found.kind === 'ok' && found.value;
}

export function valueOf<A>(found: Answer<A>): A | undefined {
  return found.kind === 'ok' ? found.value : undefined;
}

export function textIfThere(system: SetupSystem, file: string): Answer<string | undefined> {
  return fileIs(system.fileState(file), 'missing') ? ok(undefined) : system.readText(file);
}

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

function backupName(setup: OtelSetup, file: string): string {
  const prefix = `${setup.paths.home}/`;
  const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
  return (relative.startsWith('.') ? relative.slice(1) : relative).replaceAll('/', '__');
}

function backupText(setup: OtelSetup, file: string, text: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-backup')(async (ctx) => {
    const { system } = setup;
    const name = path.join(setup.paths.backups, backupName(setup, file));
    if (!fileIs(system.fileState(`${name}.orig`), 'file'))
      await ctx.use(step(system.writeText(`${name}.orig`, text)));
    await ctx.use(step(system.writeText(`${name}.${stampOf(setup.now)}`, text)));
  });
}

export function writeIfChanged(
  setup: OtelSetup,
  file: string,
  content: string,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-write')(async (ctx) => {
    const { system } = setup;
    const current = await ctx.use(step(textIfThere(system, file)));
    if (current !== undefined && sameText(current, content)) return;
    if (current !== undefined) await ctx.use(backupText(setup, file, current));
    await ctx.use(step(system.writeText(file, `${trimmed(content)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

export function readDoc(setup: OtelSetup, file: string): Op<Doc, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-doc')(async (ctx) => {
    const { system } = setup;
    const text = await ctx.use(step(textIfThere(system, file)));
    return ctx.use(step(system.parseSettings(file, text)));
  });
}

export function readPrior(setup: OtelSetup): Op<Prior, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-read-prior')(async (ctx) => {
    const { prior } = setup.paths;
    if ((await ctx.use(step(textIfThere(setup.system, prior))))?.trim() === '')
      return ctx.fail(new SetupError({ message: `${prior} is empty`, code: 1 }));
    return priorOf(await ctx.use(readDoc(setup, prior)));
  });
}

export function writePrior(setup: OtelSetup, prior: Prior): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-write-prior')(async (ctx) => {
    await ctx.use(
      step(
        setup.system.writeText(
          setup.paths.prior,
          `${JSON.stringify(prior, undefined, 2)}\n`,
          PRIVATE_FILE,
        ),
      ),
    );
  });
}

function settle(
  prior: Prior,
  file: string,
  absent: boolean,
  unset: boolean,
  changed: boolean,
): boolean {
  if (!unset) {
    if (changed && absent) markCreated(prior, file);
    return false;
  }
  const created = wasCreated(prior, file);
  if (created) forgetCreated(prior, file);
  return created;
}

function mergeDoc(
  setup: OtelSetup,
  file: string,
  change: DocChange,
  what: string,
  unset: boolean,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-merge')(async (ctx) => {
    const { system } = setup;
    const text = await ctx.use(step(textIfThere(system, file)));
    const doc = await ctx.use(step(system.parseSettings(file, text)));
    const prior = await ctx.use(readPrior(setup));
    const docBefore = JSON.stringify(doc);
    const priorBefore = JSON.stringify(prior);
    change(doc, prior);
    const changed = JSON.stringify(doc) !== docBefore;
    const created = settle(prior, file, text === undefined, unset, changed);
    if (JSON.stringify(prior) !== priorBefore) await ctx.use(writePrior(setup, prior));
    if (created && Object.keys(doc).length === 0 && !isFileLink(system.realPath, file)) {
      await ctx.use(step(system.removePath(file)));
      setup.report.change(`${what} (${file})`);
      return;
    }
    if (!changed) return;
    if (text !== undefined && text !== '') await ctx.use(backupText(setup, file, text));
    await ctx.use(step(system.writeText(file, `${JSON.stringify(doc, undefined, 2)}\n`)));
    setup.report.change(`${what} (${file})`);
  });
}

export function mergeFile(
  setup: OtelSetup,
  file: string,
  change: DocChange,
  what: string,
): Op<void, SetupError> {
  return mergeDoc(setup, file, change, what, false);
}

export function mergeIfPresent(
  setup: OtelSetup,
  file: string,
  change: DocChange,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-merge-present')(async (ctx) => {
    if (fileIs(setup.system.fileState(file), 'file'))
      await ctx.use(mergeDoc(setup, file, change, what, true));
  });
}

export function rememberAbsent(setup: OtelSetup, file: string): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-remember-absent')(async (ctx) => {
    if (!fileIs(setup.system.fileState(file), 'missing')) return;
    const prior = await ctx.use(readPrior(setup));
    const before = JSON.stringify(prior);
    markCreated(prior, file);
    if (JSON.stringify(prior) !== before) await ctx.use(writePrior(setup, prior));
  });
}

function createdAs(system: SetupSystem, prior: Prior, file: string): readonly string[] {
  const real = realPathOr(system.realPath, file);
  return createdNames(prior).filter(
    (name) => name === file || realPathOr(system.realPath, name) === real,
  );
}

export function restoreText(
  setup: OtelSetup,
  file: string,
  content: string,
  what: string,
): Op<void, SetupError> {
  return op<{ errors: SetupError }>('setup-otel-restore-text')(async (ctx) => {
    const { system } = setup;
    const prior = await ctx.use(readPrior(setup));
    const names = createdAs(system, prior, file);
    const removable =
      names.length > 0 &&
      trimmed(content) === '' &&
      !fileIs(system.fileState(file), 'missing') &&
      ![file, ...names].some((name) => isFileLink(system.realPath, name));
    if (removable) {
      await ctx.use(step(system.removePath(file)));
      setup.report.change(`${what} (${file})`);
    } else await ctx.use(writeIfChanged(setup, file, content, what));
    if (names.length === 0) return;
    for (const name of names) forgetCreated(prior, name);
    await ctx.use(writePrior(setup, prior));
  });
}

export function hasTool(setup: OtelSetup, name: string, folder: string): Op<boolean> {
  return op(`setup-otel-has-${name}`)(async ({ signal }) => {
    await yieldNow();
    const { system, paths } = setup;
    return (
      !signal.aborted &&
      (paths.searchPath
        .split(path.delimiter)
        .some((entry) => entry !== '' && holds(system.executableState(path.join(entry, name)))) ||
        fileIs(system.fileState(folder), 'folder'))
    );
  });
}

export function installedTarget(parts: OtelTarget): OtelTarget {
  const whenInstalled =
    (name: string, inner: (setup: OtelSetup) => Op<void, SetupError>) =>
    (setup: OtelSetup): Op<void, SetupError> =>
      op<{ errors: SetupError }>(`setup-otel-${name}-${parts.id}`)(async (ctx) => {
        if (await ctx.use(parts.detect(setup))) await ctx.use(inner(setup));
        else setup.report.skip(`${parts.displayName} is not installed`);
      });
  return Object.freeze({
    ...parts,
    check: whenInstalled('check', parts.check),
    enable: whenInstalled('enable', parts.enable),
  });
}
