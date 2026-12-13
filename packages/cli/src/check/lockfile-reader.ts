import { settleSync } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { DEP_SECTIONS, effectChainItems, LOCKFILES, MODULES, npmResolve } from './lockfile.ts';
import type { EffectChain } from './lockfile.ts';
import { firstProblem } from './lockfile-checks.ts';
import { pnpmGapProblem, pnpmProblem } from './lockfile-reader-pnpm.ts';
import { yarnGapProblem, yarnProblem } from './lockfile-reader-yarn.ts';

export type LockfileEffects =
  | { readonly kind: 'ok'; readonly items: readonly EffectChain[] }
  | { readonly kind: 'invalid'; readonly reason: string };

export const MAX_NPM_NESTING = 256;

const NPM_VERSIONS: readonly unknown[] = Object.freeze([1, 2, 3]);

function parseJson(text: string): { readonly value: unknown } | undefined {
  const parsed = settleSync((): unknown => JSON.parse(text));
  return parsed.kind === 'ok' ? { value: parsed.value } : undefined;
}

const npmAt = (path: string): string => `"packages" entry ${path === '' ? '""' : path}`;

function npmV1EntryProblem(at: string, entry: unknown): string | undefined {
  if (!isRecord(entry)) return `"dependencies" entry ${at} is not an object`;
  if (typeof entry['version'] !== 'string') return `"dependencies" entry ${at} has no version`;
  const nested = entry['dependencies'];
  if (nested === undefined || isRecord(nested)) return undefined;
  return `"dependencies" entry ${at}: dependencies is not an object`;
}

function npmV1Problem(lock: Readonly<Record<string, unknown>>): string | undefined {
  if (lock['packages'] !== undefined) {
    return 'lockfileVersion 1 has "packages", which only versions 2 and 3 have';
  }
  const declared = lock['dependencies'];
  const top = declared === undefined ? {} : declared;
  if (!isRecord(top)) return '"dependencies" is not an object';
  const root: readonly string[] = [];
  const open = [{ map: top, path: root }];
  for (const { map, path } of open) {
    if (path.length >= MAX_NPM_NESTING) {
      return `"dependencies" nest deeper than ${String(MAX_NPM_NESTING)} levels`;
    }
    for (const [name, entry] of Object.entries(map)) {
      const at = [...path, name];
      const problem = npmV1EntryProblem(at.join(' > '), entry);
      if (problem !== undefined) return problem;
      const nested = isRecord(entry) ? entry['dependencies'] : undefined;
      if (isRecord(nested)) open.push({ map: nested, path: at });
    }
  }
  return undefined;
}

function npmFieldProblem(at: string, field: string, deps: unknown): string | undefined {
  if (deps === undefined) return undefined;
  if (!isRecord(deps)) return `${at}: ${field} is not an object`;
  const bad = Object.keys(deps).find((name) => typeof deps[name] !== 'string');
  return bad === undefined ? undefined : `${at}: ${field} entry ${bad} is not a string`;
}

function npmEntryProblem(path: string, entry: unknown): string | undefined {
  const at = npmAt(path);
  if (!isRecord(entry)) return `${at} is not an object`;
  const installed = path.includes(MODULES) && entry['link'] !== true;
  if (installed && typeof entry['version'] !== 'string') return `${at} has no version`;
  const name = entry['name'];
  if (name !== undefined && typeof name !== 'string') return `${at}: name is not a string`;
  return firstProblem([...DEP_SECTIONS, 'peerDependencies'], (field) =>
    npmFieldProblem(at, field, entry[field]),
  );
}

function npmProblem(text: string): string | undefined {
  const parsed = parseJson(text);
  if (parsed === undefined) return 'not valid JSON';
  const lock = parsed.value;
  if (!isRecord(lock)) return 'the top level is not an object';
  const version = lock['lockfileVersion'];
  if (version === undefined) return 'no lockfileVersion';
  if (!NPM_VERSIONS.includes(version)) {
    return `lockfileVersion ${JSON.stringify(version)} is not supported (1, 2 or 3)`;
  }
  if (version === 1) return npmV1Problem(lock);
  const packages = lock['packages'];
  if (packages === undefined) return '"packages" is missing';
  if (!isRecord(packages)) return '"packages" is not an object';
  return firstProblem(Object.entries(packages), ([path, entry]) => npmEntryProblem(path, entry));
}

function npmLinkProblem(
  packages: Readonly<Record<string, unknown>>,
  at: string,
  target: unknown,
): string | undefined {
  if (typeof target !== 'string') return `${at} is a link without a resolved path`;
  if (!Object.hasOwn(packages, target)) return `${at} links to ${target}, which has no entry`;
  const entry = packages[target];
  if (!isRecord(entry) || entry['link'] !== true) return undefined;
  return `${at} links to ${target}, which is itself a link`;
}

function npmEdgeProblem(
  packages: Readonly<Record<string, unknown>>,
  path: string,
  entry: Readonly<Record<string, unknown>>,
): string | undefined {
  const fields = path.includes(MODULES) ? ['dependencies'] : ['dependencies', 'devDependencies'];
  const names = fields.flatMap((field) => {
    const deps = entry[field];
    return isRecord(deps) ? Object.keys(deps) : [];
  });
  return firstProblem(names, (name) => {
    const target = npmResolve(packages, path, name);
    if (Object.hasOwn(packages, target)) return undefined;
    return `${npmAt(path)} depends on ${name}, which resolves to no entry (${target})`;
  });
}

function npmGapProblem(text: string): string | undefined {
  const lock = parseJson(text)?.value;
  const packages = isRecord(lock) ? lock['packages'] : undefined;
  if (!isRecord(packages)) return undefined;
  return firstProblem(Object.entries(packages), ([path, entry]) => {
    if (!isRecord(entry)) return undefined;
    if (entry['link'] === true) return npmLinkProblem(packages, npmAt(path), entry['resolved']);
    return npmEdgeProblem(packages, path, entry);
  });
}

interface Format {
  readonly structure: (text: string) => string | undefined;
  readonly gap: (text: string) => string | undefined;
}

const FORMATS: ReadonlyMap<string, Format> = new Map([
  ['pnpm-lock.yaml', { structure: pnpmProblem, gap: pnpmGapProblem }],
  ['package-lock.json', { structure: npmProblem, gap: npmGapProblem }],
  ['yarn.lock', { structure: yarnProblem, gap: yarnGapProblem }],
]);

const invalid = (reason: string): LockfileEffects => ({ kind: 'invalid', reason });

export function readLockfileEffects(file: string, text: string): LockfileEffects {
  const format = FORMATS.get(file);
  if (format === undefined) {
    return invalid(`${file} is not a lockfile this reader knows (${LOCKFILES.join(', ')})`);
  }
  if (text.trim() === '') return invalid('the file is empty');
  const problem = format.structure(text) ?? format.gap(text);
  if (problem !== undefined) return invalid(problem);
  return { kind: 'ok', items: effectChainItems(file, text) };
}
