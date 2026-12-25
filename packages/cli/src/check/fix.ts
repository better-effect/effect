import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { causeOf, op, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { airlockFixes } from './fix-airlock.ts';
import { requireAwaitFixes } from './fix-require-await.ts';
import { lintFixes } from './lint.ts';
import { missingNamedErrorGenerator } from './named-error-generator.ts';
import { emptyAssertionFixes } from './fix-empty-assertion.ts';
import { errorMessage } from '@better-effect/kernel/guards';
import { wrongArgumentFixes } from './fix-wrong-argument.ts';
import { schemaCallFixes } from './fix-schema-calls.ts';
import { capturePorts, CheckFixError, resolveTarget } from './fix-target.ts';
export { applyMechanicalFixes } from './fix-write.ts';

export interface FileEdit {
  readonly file: string;
  readonly text: string;
  readonly importer?: string;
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
  readonly importers?: ReadonlyMap<string, string>;
  readonly sites?: readonly FixSite[];
}

export type AppliedFixes =
  | { readonly written: true; readonly lines: readonly string[] }
  | { readonly written: false; readonly changed: readonly string[] };

export const FIX_GENERATORS: readonly FixGenerator[] = Object.freeze([
  requireAwaitFixes,
  airlockFixes,
  wrongArgumentFixes,
  schemaCallFixes,
  missingNamedErrorGenerator,
  emptyAssertionFixes,
]);

export const CONFIRM_ANSWERS: readonly string[] = Object.freeze(['y', 'yes']);

const LINT_PRODUCER = 'lint';

type Snapshot = Map<string, Promise<string | undefined>>;

interface Collected {
  readonly texts: Map<string, string>;
  readonly producers: Map<string, string[]>;
  readonly snapshot: Snapshot;
  readonly sites: FixSite[];
  readonly importers: Map<string, string>;
}

function keyOf(cwd: string, file: string): string {
  return relative(cwd, resolve(cwd, file)).split(sep).join('/');
}

function isInside(key: string): boolean {
  return key !== '' && key !== '..' && !key.startsWith('../') && !isAbsolute(key);
}

async function readIfPresent(ports: Ports, file: string): Promise<string | undefined> {
  return (await ports.fs.exists(file)) ? ports.fs.readText(file) : undefined;
}

function snapshotReader(
  cwd: string,
  ports: Ports,
  collected: Collected,
  read: Set<string>,
): FixContext['read'] {
  const firstRead = (key: string, file: string) =>
    op('firstRead')(async (): Promise<string | undefined> => {
      const outcome = await attempt(async () => readIfPresent(ports, resolve(cwd, file)));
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
  op('runGenerator')(async (): Promise<void> => {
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
      if (edit.importer !== undefined) collected.importers.set(key, keyOf(cwd, edit.importer));
      addProducer(collected.producers, key, generator.id);
    }
  });

function emptyCollected(): Collected {
  return {
    texts: new Map(),
    producers: new Map(),
    snapshot: new Map(),
    sites: [],
    importers: new Map(),
  };
}

function sortedSites(sites: readonly FixSite[]): readonly FixSite[] {
  return [...sites].toSorted((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.line - b.line;
  });
}

const targetsOf = (cwd: string, ports: Ports, producers: ReadonlyMap<string, readonly string[]>) =>
  op('targetsOf')(async (ctx): Promise<Map<string, string>> => {
    const rootPath = ports.fs.realpath;
    if (rootPath === undefined)
      return panic(
        new CheckFixError({ message: 'check --fix needs a file system port with realpath' }),
      );
    const root = await rootPath(cwd);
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
      const target = await ctx.use(resolveTarget(ports, join(cwd, key)));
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
    const collected = emptyCollected();
    const captured = await ctx.use(capturePorts(ports));
    for (const [key, fix] of await ctx.use(lintFixes(cwd, captured, scope))) {
      collected.texts.set(key, fix.text);
      collected.snapshot.set(key, Promise.resolve(fix.base));
      collected.producers.set(key, [LINT_PRODUCER]);
    }
    for (const generator of generators) {
      await ctx.use(runGenerator(cwd, captured, collected, scope, generator));
    }
    const targets = await ctx.use(targetsOf(cwd, captured, collected.producers));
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
      importers: collected.importers,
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
