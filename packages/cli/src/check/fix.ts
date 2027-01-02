import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { causeOf, NamedError, op, panic, run, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { writeAtomic } from '../atomic-write.ts';
import type { Ports } from '../ports.ts';
import { airlockFixes } from './fix-airlock.ts';
import { requireAwaitFixes } from './fix-require-await.ts';
import { lintFixes } from './lint.ts';
import { missingNamedErrorGenerator } from './named-error-generator.ts';
import { emptyAssertionFixes } from './fix-empty-assertion.ts';
import { jsonAssertionFixes } from './fix-json-assertion.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { typeAssertionFixes } from './fix-type-assertion.ts';

export interface FileEdit {
  readonly file: string;
  readonly text: string;
}

export interface FixSite {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly outcome: 'mechanical' | 'left';
  readonly suggestion?: string;
}

export interface FixContext {
  readonly cwd: string;
  readonly ports: Ports;
  readonly scope: readonly string[];
  readonly read: (file: string) => Promise<string | undefined>;
  readonly site: (site: FixSite) => void;
}

export interface FixGenerator {
  readonly id: string;
  readonly generate: (context: FixContext) => Promise<readonly FileEdit[]>;
}

export interface CheckInteraction {
  readonly interactive: boolean;
  readonly ask: (question: string) => Promise<string>;
}

export interface CheckFixHooks {
  readonly interaction?: CheckInteraction;
  readonly generators?: readonly FixGenerator[];
}

export interface MechanicalFixes {
  readonly texts: ReadonlyMap<string, string>;
  readonly producers: ReadonlyMap<string, readonly string[]>;
  readonly originals: ReadonlyMap<string, string | undefined>;
  readonly targets: ReadonlyMap<string, string>;
  readonly sites?: readonly FixSite[];
}

export type AppliedFixes =
  | { readonly written: true; readonly lines: readonly string[] }
  | { readonly written: false; readonly changed: readonly string[] };

export const FIX_GENERATORS: readonly FixGenerator[] = Object.freeze([
  requireAwaitFixes,
  airlockFixes,
  typeAssertionFixes,
  missingNamedErrorGenerator,
  emptyAssertionFixes,
  jsonAssertionFixes,
]);

export const CONFIRM_ANSWERS: readonly string[] = Object.freeze(['y', 'yes']);

const LINT_PRODUCER = 'lint';

const DRIFT_ERROR_CODES: readonly string[] = Object.freeze([
  'ENOENT',
  'ENOTDIR',
  'EISDIR',
  'ELOOP',
]);

class CheckFixError extends NamedError('CheckFixError')<{ readonly message: string }> {}

type Realpath = (path: string) => Promise<string>;

type Snapshot = Map<string, Promise<string | undefined>>;

interface Collected {
  readonly texts: Map<string, string>;
  readonly producers: Map<string, string[]>;
  readonly snapshot: Snapshot;
  readonly sites: FixSite[];
}

function keyOf(cwd: string, file: string): string {
  return relative(cwd, resolve(cwd, file)).split(sep).join('/');
}

function isInside(key: string): boolean {
  return key !== '' && key !== '..' && !key.startsWith('../') && !isAbsolute(key);
}

function isMissing(error: unknown): boolean {
  return errorCode(error) === 'ENOENT';
}

function isVanished(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && DRIFT_ERROR_CODES.includes(code);
}

const resolveTarget = (realpath: Realpath, file: string) =>
  op('resolveTarget')(async (ctx): Promise<string> => {
    const resolved = await ctx.use(settle(op('realPathOfTarget')(async () => realpath(file))));
    if (resolved.kind === 'aborted') return panic(resolved.reason);
    if (resolved.kind === 'ok') return resolved.value;
    if (!isMissing(causeOf(resolved))) return panic(causeOf(resolved));
    return join(await realpath(dirname(file)), basename(file));
  });

async function readIfPresent(ports: Ports, file: string): Promise<string | undefined> {
  return (await ports.fs.exists(file)) ? ports.fs.readText(file) : undefined;
}

function realpathOf(ports: Ports): Realpath {
  const { realpath, createText } = ports.fs;
  if (realpath === undefined || createText === undefined) {
    return panic(
      new CheckFixError({
        message: 'check --fix needs a file system port with realpath and createText',
      }),
    );
  }
  return realpath;
}

function snapshotReader(
  cwd: string,
  ports: Ports,
  collected: Collected,
  read: Set<string>,
): FixContext['read'] {
  const firstRead = (key: string, file: string) =>
    op('firstRead')(async (ctx): Promise<string | undefined> => {
      const outcome = await ctx.use(
        settle(op('readSnapshot')(async () => readIfPresent(ports, resolve(cwd, file)))),
      );
      if (outcome.kind === 'ok') return outcome.value;
      collected.snapshot.delete(key);
      return panic(causeOf(outcome));
    });
  return async (file) => {
    const key = keyOf(cwd, file);
    const pending = collected.texts.get(key);
    if (pending !== undefined) {
      read.add(key);
      return pending;
    }
    const base =
      collected.snapshot.get(key) ??
      (async () => {
        const first = await run(firstRead(key, file));
        return first.kind === 'ok' ? first.value : panic(causeOf(first));
      })();
    collected.snapshot.set(key, base);
    const text = await base;
    read.add(key);
    return text;
  };
}

function addProducer(producers: Map<string, string[]>, key: string, id: string): void {
  const known = producers.get(key) ?? [];
  if (!known.includes(id)) producers.set(key, [...known, id]);
}

const runGenerator = (
  cwd: string,
  ports: Ports,
  collected: Collected,
  scope: readonly string[],
  generator: FixGenerator,
) =>
  op('runGenerator')(async (ctx): Promise<void> => {
    const read = new Set<string>();
    const generated = await ctx.use(
      settle(
        op('generateEdits')(async () =>
          generator.generate({
            cwd,
            ports,
            scope,
            read: snapshotReader(cwd, ports, collected, read),
            site: (site) => void collected.sites.push(site),
          }),
        ),
      ),
    );
    if (generated.kind === 'aborted') return panic(generated.reason);
    if (generated.kind !== 'ok') {
      return panic(
        new CheckFixError({
          message: `fix generator ${generator.id} failed: ${errorMessage(causeOf(generated))}`,
        }),
      );
    }
    for (const edit of generated.value) {
      const key = keyOf(cwd, edit.file);
      if (!read.has(key)) {
        return panic(
          new CheckFixError({
            message: `fix ${generator.id} edits ${key} without reading it through context.read`,
          }),
        );
      }
      const current = collected.texts.get(key) ?? (await collected.snapshot.get(key));
      if (edit.text === current) continue;
      collected.texts.set(key, edit.text);
      addProducer(collected.producers, key, generator.id);
    }
  });

function emptyCollected(): Collected {
  return { texts: new Map(), producers: new Map(), snapshot: new Map(), sites: [] };
}

function sortedSites(sites: readonly FixSite[]): readonly FixSite[] {
  return [...sites].toSorted((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.line - b.line;
  });
}

const targetsOf = (
  cwd: string,
  realpath: Realpath,
  producers: ReadonlyMap<string, readonly string[]>,
) =>
  op('targetsOf')(async (ctx): Promise<Map<string, string>> => {
    const root = await realpath(cwd);
    const targets = new Map<string, string>();
    for (const key of [...producers.keys()].toSorted()) {
      const producer = producers.get(key)?.[0] ?? LINT_PRODUCER;
      if (!isInside(key)) {
        return panic(
          new CheckFixError({
            message: `fix ${producer} targets ${key}, which is outside the project`,
          }),
        );
      }
      const target = await ctx.use(resolveTarget(realpath, join(cwd, key)));
      if (!isInside(relative(root, target))) {
        return panic(
          new CheckFixError({
            message: `fix ${producer} targets ${key}, which resolves outside the project to ${target}`,
          }),
        );
      }
      targets.set(key, target);
    }
    return targets;
  });

function refuseSharedTarget(targets: ReadonlyMap<string, string>): void {
  const seen = new Map<string, string>();
  for (const [key, target] of targets) {
    const first = seen.get(target);
    if (first !== undefined) {
      return panic(
        new CheckFixError({
          message: `fixes for ${first} and ${key} resolve to the same file ${target}; edit it through one path only`,
        }),
      );
    }
    seen.set(target, key);
  }
}

export const collectMechanicalFixes = (
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
  scope: readonly string[],
): Op<MechanicalFixes> =>
  op('collectMechanicalFixes')(async (ctx): Promise<MechanicalFixes> => {
    const realpath = realpathOf(ports);
    const collected = emptyCollected();
    for (const [key, fix] of await ctx.use(lintFixes(cwd, ports, scope))) {
      collected.texts.set(key, fix.text);
      collected.snapshot.set(key, Promise.resolve(fix.base));
      collected.producers.set(key, [LINT_PRODUCER]);
    }
    for (const generator of generators) {
      await ctx.use(runGenerator(cwd, ports, collected, scope, generator));
    }
    const targets = await ctx.use(targetsOf(cwd, realpath, collected.producers));
    refuseSharedTarget(targets);
    const originals = new Map<string, string | undefined>();
    for (const key of collected.texts.keys()) {
      originals.set(key, await collected.snapshot.get(key));
    }
    return {
      texts: collected.texts,
      producers: collected.producers,
      originals,
      targets,
      sites: sortedSites(collected.sites),
    };
  });

export const scanFixSites = (
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
  scope: readonly string[],
): Op<readonly FixSite[]> =>
  op('scanFixSites')(async (ctx): Promise<readonly FixSite[]> => {
    const collected = emptyCollected();
    for (const generator of generators) {
      await ctx.use(runGenerator(cwd, ports, collected, scope, generator));
    }
    return sortedSites(collected.sites);
  });

async function hasEntry(ports: Ports, target: string): Promise<boolean> {
  const { entryExists } = ports.fs;
  if (entryExists !== undefined) return entryExists(target);
  return (await ports.fs.list(dirname(target))).includes(basename(target));
}

const matchesOriginal = (
  ports: Ports,
  file: string,
  target: string,
  original: string | undefined,
) =>
  op('matchesOriginal')(async (ctx): Promise<boolean> => {
    const now = await ctx.use(resolveTarget(realpathOf(ports), file));
    if (now !== target || (await readIfPresent(ports, target)) !== original) return false;
    return original !== undefined || !(await hasEntry(ports, target));
  });

const isUnchanged = (ports: Ports, file: string, target: string, original: string | undefined) =>
  op('isUnchanged')(async (ctx): Promise<boolean> => {
    const checked = await ctx.use(settle(matchesOriginal(ports, file, target, original)));
    if (checked.kind === 'aborted') return panic(checked.reason);
    if (checked.kind === 'ok') return checked.value;
    return isVanished(causeOf(checked)) ? false : panic(causeOf(checked));
  });

const changedFiles = (cwd: string, ports: Ports, fixes: MechanicalFixes) =>
  op('changedFiles')(async (ctx): Promise<string[]> => {
    const changed: string[] = [];
    for (const [key, target] of fixes.targets) {
      const original = fixes.originals.get(key);
      if (!(await ctx.use(isUnchanged(ports, join(cwd, key), target, original)))) {
        changed.push(key);
      }
    }
    return changed;
  });

export const applyMechanicalFixes = (
  cwd: string,
  ports: Ports,
  fixes: MechanicalFixes,
): Op<AppliedFixes> =>
  op('applyMechanicalFixes')(async (ctx): Promise<AppliedFixes> => {
    const changed = await ctx.use(changedFiles(cwd, ports, fixes));
    if (changed.length > 0) return { written: false, changed };
    const lines: string[] = [];
    for (const [key, target] of fixes.targets) {
      const text = fixes.texts.get(key);
      if (text === undefined) continue;
      const written = await ctx.use(settle(writeAtomic(ports, target, text)));
      if (written.kind === 'aborted') return panic(written.reason);
      if (written.kind !== 'ok') {
        return panic(
          new CheckFixError({
            message: `could not write ${key}: ${errorMessage(causeOf(written))}`,
          }),
        );
      }
      lines.push(`fixed: ${key} (${(fixes.producers.get(key) ?? []).join(', ')})`);
    }
    return { written: true, lines };
  });
