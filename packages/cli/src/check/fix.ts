import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { refuse, rethrow } from '../airlocks/refuse.ts';
import { writeAtomic } from '../atomic-write.ts';
import type { Ports } from '../ports.ts';
import { airlockFixes } from './fix-airlock.ts';
import { requireAwaitFixes } from './fix-require-await.ts';
import { lintFixes } from './lint.ts';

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

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function keyOf(cwd: string, file: string): string {
  return relative(cwd, resolve(cwd, file)).split(sep).join('/');
}

function isInside(key: string): boolean {
  return key !== '' && key !== '..' && !key.startsWith('../') && !isAbsolute(key);
}

function codeOf(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

function isMissing(error: unknown): boolean {
  return codeOf(error) === 'ENOENT';
}

function isVanished(error: unknown): boolean {
  const code = codeOf(error);
  return code !== undefined && DRIFT_ERROR_CODES.includes(code);
}

async function resolveTarget(realpath: Realpath, file: string): Promise<string> {
  const resolved = await attempt(async () => realpath(file));
  if (resolved.ok) return resolved.value;
  if (!isMissing(resolved.error)) return rethrow(resolved.error);
  return join(await realpath(dirname(file)), basename(file));
}

async function readIfPresent(ports: Ports, file: string): Promise<string | undefined> {
  return (await ports.fs.exists(file)) ? ports.fs.readText(file) : undefined;
}

function realpathOf(ports: Ports): Realpath {
  const { realpath, createText } = ports.fs;
  if (realpath === undefined || createText === undefined) {
    return refuse(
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
    if (outcome.ok) return outcome.value;
    collected.snapshot.delete(key);
    return rethrow(outcome.error);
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
  if (!generated.ok) {
    return refuse(
      new CheckFixError({
        message: `fix generator ${generator.id} failed: ${messageOf(generated.error)}`,
      }),
    );
  }
  for (const edit of generated.value) {
    const key = keyOf(cwd, edit.file);
    if (!read.has(key)) {
      return refuse(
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

async function targetsOf(
  cwd: string,
  realpath: Realpath,
  producers: ReadonlyMap<string, readonly string[]>,
): Promise<Map<string, string>> {
  const root = await realpath(cwd);
  const targets = new Map<string, string>();
  for (const key of [...producers.keys()].toSorted()) {
    const producer = producers.get(key)?.[0] ?? LINT_PRODUCER;
    if (!isInside(key)) {
      return refuse(
        new CheckFixError({
          message: `fix ${producer} targets ${key}, which is outside the project`,
        }),
      );
    }
    const target = await resolveTarget(realpath, join(cwd, key));
    if (!isInside(relative(root, target))) {
      return refuse(
        new CheckFixError({
          message: `fix ${producer} targets ${key}, which resolves outside the project to ${target}`,
        }),
      );
    }
    targets.set(key, target);
  }
  return targets;
}

function refuseSharedTarget(targets: ReadonlyMap<string, string>): void {
  const seen = new Map<string, string>();
  for (const [key, target] of targets) {
    const first = seen.get(target);
    if (first !== undefined) {
      return refuse(
        new CheckFixError({
          message: `fixes for ${first} and ${key} resolve to the same file ${target}; edit it through one path only`,
        }),
      );
    }
    seen.set(target, key);
  }
}

export async function collectMechanicalFixes(
  cwd: string,
  ports: Ports,
  generators: readonly FixGenerator[],
  scope: readonly string[],
): Promise<MechanicalFixes> {
  const realpath = realpathOf(ports);
  const collected = emptyCollected();
  for (const [key, fix] of await lintFixes(cwd, ports, scope)) {
    collected.texts.set(key, fix.text);
    collected.snapshot.set(key, Promise.resolve(fix.base));
    collected.producers.set(key, [LINT_PRODUCER]);
  }
  for (const generator of generators) {
    await runGenerator(cwd, ports, collected, scope, generator);
  }
  const targets = await targetsOf(cwd, realpath, collected.producers);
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
}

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
  if (checked.ok) return checked.value;
  return isVanished(checked.error) ? false : rethrow(checked.error);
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
    const written = await attempt(async () => writeAtomic(ports, target, text));
    if (!written.ok) {
      return refuse(
        new CheckFixError({ message: `could not write ${key}: ${messageOf(written.error)}` }),
      );
    }
    lines.push(`fixed: ${key} (${(fixes.producers.get(key) ?? []).join(', ')})`);
  }
  return { written: true, lines };
}
