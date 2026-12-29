import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { writeAtomic } from './atomic-write.ts';
import type { DependencyPlan } from './deps-types.ts';
import type { Ports } from './ports.ts';
import type { ScriptEdit } from './tooling-cleanup.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { removeTsconfigPlugins } from './tooling-cleanup.ts';
import type { DependencyChange, ProjectInfo, ToolingChange } from './types.ts';

function indentOf(text: string): string {
  return /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
}

function isSorted(keys: readonly string[]): boolean {
  return keys.every((key, index) => index === 0 || (keys[index - 1] ?? '') <= key);
}

function sortedIfSorted(
  existing: Readonly<Record<string, unknown>>,
  added: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  const addedNames = Object.keys(added).toSorted();
  for (const name of addedNames) merged[name] = added[name];
  if (!isSorted(Object.keys(existing))) return merged;
  return Object.fromEntries(Object.entries(merged).toSorted(([a], [b]) => byName(a, b)));
}

function byName(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function pnpmWithout(pnpm: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(pnpm).filter(([key, value]) => !(key === 'overrides' && isEmptyRecord(value))),
  );
}

function isEmptyRecord(value: unknown): boolean {
  return isRecord(value) && Object.keys(value).length === 0;
}

function dropEntry(
  holder: Readonly<Record<string, unknown>>,
  key: string,
  name: string,
): Readonly<Record<string, unknown>> {
  const map = holder[key];
  if (!isRecord(map) || !Object.hasOwn(map, name)) return holder;
  const rest = Object.fromEntries(Object.entries(map).filter(([entry]) => entry !== name));
  return { ...holder, [key]: rest };
}

function withRemovals(
  manifest: Readonly<Record<string, unknown>>,
  removed: readonly DependencyChange[],
): Record<string, unknown> {
  let top: Readonly<Record<string, unknown>> = manifest;
  const initial = manifest['pnpm'];
  let pnpm: Readonly<Record<string, unknown>> = isRecord(initial) ? initial : {};
  const touched = new Set<string>();
  for (const change of removed) {
    if (change.field === 'pnpm.overrides') {
      const next = dropEntry(pnpm, 'overrides', change.name);
      if (next !== pnpm) touched.add('pnpm');
      pnpm = next;
    } else {
      const next = dropEntry(top, change.field, change.name);
      if (next !== top) touched.add(change.field);
      top = next;
    }
  }
  const withPnpm = touched.has('pnpm') ? { ...top, pnpm: pnpmWithout(pnpm) } : top;
  return Object.fromEntries(
    Object.entries(withPnpm).filter(([key, value]) => !(touched.has(key) && isEmptyRecord(value))),
  );
}

function withScriptEdits(
  manifest: Record<string, unknown>,
  edits: readonly ScriptEdit[],
): Record<string, unknown> {
  const scripts = manifest['scripts'];
  if (edits.length === 0 || !isRecord(scripts)) return manifest;
  const next: Record<string, unknown> = {};
  for (const [name, command] of Object.entries(scripts)) {
    const edit = edits.find((candidate) => candidate.name === name);
    if (edit === undefined) next[name] = command;
    else if (edit.command !== undefined) next[name] = edit.command;
  }
  if (Object.keys(next).length > 0) return { ...manifest, scripts: next };
  return Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'scripts'));
}

function applyToManifest(
  manifest: Readonly<Record<string, unknown>>,
  changes: readonly DependencyChange[],
  edits: readonly ScriptEdit[] = [],
): Record<string, unknown> {
  const result = withScriptEdits(
    withRemovals(
      manifest,
      changes.filter((change) => change.action === 'removed'),
    ),
    edits,
  );
  for (const field of ['dependencies', 'devDependencies'] as const) {
    const added: Record<string, string> = {};
    for (const change of changes) {
      if (change.action === 'added' && change.field === field) added[change.name] = change.spec;
    }
    if (Object.keys(added).length === 0) continue;
    const existing = isRecord(result[field]) ? result[field] : {};
    result[field] = sortedIfSorted(existing, added);
  }
  return result;
}

export type Manager = 'pnpm' | 'yarn' | 'npm' | 'bun';

const LOCKFILES: Readonly<Record<string, Manager>> = Object.freeze({
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'package-lock.json': 'npm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
});

export async function packageManager(
  project: ProjectInfo,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Promise<Manager> {
  for (const [lockfile, manager] of Object.entries(LOCKFILES)) {
    if (await ports.fs.exists(join(project.cwd, lockfile))) return manager;
  }
  const declared = manifest['packageManager'];
  const name = typeof declared === 'string' ? declared.split('@')[0] : undefined;
  return name === 'pnpm' || name === 'yarn' || name === 'bun' ? name : 'npm';
}

export const cleanTsconfigs = (
  project: ProjectInfo,
  removedTooling: readonly string[],
  ports: Ports,
): Op<readonly ToolingChange[]> =>
  op('cleanTsconfigs')(async (ctx): Promise<readonly ToolingChange[]> => {
    if (removedTooling.length === 0) return [];
    const names = new Set(removedTooling);
    const tsconfigName = /^(tsconfig(\..+)?|jsconfig)\.json$/;
    const changes: ToolingChange[] = [];
    for (const file of [...(await ports.fs.list(project.cwd))].toSorted()) {
      if (!tsconfigName.test(file)) continue;
      const path = join(project.cwd, file);
      const text = await ports.fs.readText(path);
      const result = removeTsconfigPlugins(file, text, names);
      if (result.removed.length === 0) continue;
      await ctx.use(writeAtomic(ports, path, result.text));
      for (const name of result.removed) {
        changes.push({
          kind: 'tsconfig-plugin-removed',
          file,
          name,
          before: name,
          reason: 'compilerOptions.plugins entry of a removed package',
        });
      }
    }
    return changes;
  });

export const writeManifest = (
  path: string,
  text: string,
  parsed: Readonly<Record<string, unknown>>,
  plan: DependencyPlan,
  ports: Ports,
): Op<void> =>
  op('writeManifest')(async (ctx): Promise<void> => {
    const edits = plan.scriptEdits ?? [];
    if (plan.changes.length === 0 && edits.length === 0) return;
    const next = JSON.stringify(applyToManifest(parsed, plan.changes, edits), null, indentOf(text));
    await ctx.use(writeAtomic(ports, path, text.endsWith('\n') ? `${next}\n` : next));
  });
