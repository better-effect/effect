import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { causeOf, NamedError, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { attempt } from '../airlocks/attempt.ts';
import { promiseOfOp } from '../airlocks/op-promise.ts';
import { writeAtomic } from '../atomic-write.ts';
import type { Ports } from '../ports.ts';
import { airlockFixes } from './fix-airlock.ts';
import { requireAwaitFixes } from './fix-require-await.ts';
import { missingNamedErrorGenerator } from './named-error-generator.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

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
  missingNamedErrorGenerator,
]);

export const CONFIRM_ANSWERS: readonly string[] = Object.freeze(['y', 'yes']);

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

function isMissing(error: unknown): boolean {
  return errorCode(error) === 'ENOENT';
}

function isVanished(error: unknown): boolean {
  const code = errorCode(error);
  return code !== undefined && DRIFT_ERROR_CODES.includes(code);
}

async function resolveTarget(realpath: Realpath, file: string): Promise<string> {
  const resolved = await attempt(async () => realpath(file));
  if (resolved.kind === 'ok') return resolved.value;
  if (!isMissing(causeOf(resolved))) return panic(causeOf(resolved));
  return join(await realpath(dirname(file)), basename(file));
}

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
  const firstRead = async (key: string, file: string): Promise<string | undefined> => {
    const outcome = await attempt(async () => readIfPresent(ports, resolve(cwd, file)));
    if (outcome.kind === 'ok') return outcome.value;
    collected.snapshot.delete(key);
    return panic(causeOf(outcome));
  };
  return async (file) => {
    const key = keyOf(cwd, file);
    const pending = collected.texts.get(key);
    if (pending !== undefined) {
      read.add(key);
      return pending;
    }
    const base = collected.snapshot.get(key) ?? firstRead(key, file);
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

async function runGenerator(
  cwd: string,
  ports: Ports,
  collected: Collected,
  scope: readonly string[],
  generator: FixGenerator,
): Promise<void> {
  const read = new Set<string>();
  const generated = await attempt(async () =>
    generator.generate({
      cwd,
      ports,
      scope,
      read: snapshotReader(cwd, ports, collected, read),
      site: (site) => void collected.sites.push(site),
    }),
  );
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
}

function emptyCollected(): Collected {
  return { texts: new Map(), producers: new Map(), snapshot: new Map(), sites: [] };
}

function sortedSites(sites: readonly FixSite[]): readonly FixSite[] {
  return [...sites].toSorted((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.line - b.line;
  });
}

export const collectMechanicalFixes: (
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
  scope: readonly string[],
) => Op<MechanicalFixes> = notImplemented;

export async function scanFixSites(
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
  scope: readonly string[],
): Promise<readonly FixSite[]> {
  const collected = emptyCollected();
  for (const generator of generators) {
    await runGenerator(cwd, ports, collected, scope, generator);
  }
  return sortedSites(collected.sites);
}

async function hasEntry(ports: Ports, target: string): Promise<boolean> {
  const { entryExists } = ports.fs;
  if (entryExists !== undefined) return entryExists(target);
  return (await ports.fs.list(dirname(target))).includes(basename(target));
}

async function matchesOriginal(
  ports: Ports,
  file: string,
  target: string,
  original: string | undefined,
): Promise<boolean> {
  const now = await resolveTarget(realpathOf(ports), file);
  if (now !== target || (await readIfPresent(ports, target)) !== original) return false;
  return original !== undefined || !(await hasEntry(ports, target));
}

async function isUnchanged(
  ports: Ports,
  file: string,
  target: string,
  original: string | undefined,
): Promise<boolean> {
  const checked = await attempt(async () => matchesOriginal(ports, file, target, original));
  if (checked.kind === 'ok') return checked.value;
  return isVanished(causeOf(checked)) ? false : panic(causeOf(checked));
}

async function changedFiles(cwd: string, ports: Ports, fixes: MechanicalFixes): Promise<string[]> {
  const changed: string[] = [];
  for (const [key, target] of fixes.targets) {
    const original = fixes.originals.get(key);
    if (!(await isUnchanged(ports, join(cwd, key), target, original))) changed.push(key);
  }
  return changed;
}

export async function applyMechanicalFixes(
  cwd: string,
  ports: Ports,
  fixes: MechanicalFixes,
): Promise<AppliedFixes> {
  const changed = await changedFiles(cwd, ports, fixes);
  if (changed.length > 0) return { written: false, changed };
  const lines: string[] = [];
  for (const [key, target] of fixes.targets) {
    const text = fixes.texts.get(key);
    if (text === undefined) continue;
    const written = await attempt(async () => promiseOfOp(writeAtomic(ports, target, text)));
    if (written.kind !== 'ok') {
      return panic(
        new CheckFixError({ message: `could not write ${key}: ${errorMessage(causeOf(written))}` }),
      );
    }
    lines.push(`fixed: ${key} (${(fixes.producers.get(key) ?? []).join(', ')})`);
  }
  return { written: true, lines };
}
