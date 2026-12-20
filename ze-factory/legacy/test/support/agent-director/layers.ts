import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MODULES, OWNERS } from './layer-owners.ts';
import type { Owner } from './layer-owners.ts';

export { OWNERS } from './layer-owners.ts';
export type { Owner } from './layer-owners.ts';

const SOURCE_SUFFIX = '.ts';
const BARREL = 'index.ts';
const IMPORT_FROM: Readonly<RegExp> = Object.freeze(
  /\b(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/gu,
);

const SHIM_FORM: Readonly<RegExp> = Object.freeze(
  /^(?:export (?:type )?\{[^}]*\} from '@better-effect\/zf-[^']+';\s*)+$/u,
);
const PACKAGE_EXPORT: Readonly<RegExp> = Object.freeze(
  /\bexport (?:type )?\{[^}]*\} from '@better-effect\/zf-/u,
);

const CONTRACTS: readonly Owner[] = Object.freeze([
  'model',
  'ports',
  'harness-contract',
  'session-host-contract',
]);
const ADAPTERS: readonly Owner[] = Object.freeze([
  'herdr',
  'tracker-github',
  'git',
  'host-node',
  'telemetry',
]);
const DOMAINS: readonly Owner[] = Object.freeze([
  'process-rules',
  'state',
  'eligibility',
  'claims',
  'worktrees',
  'work-order',
  'effects',
  'gates',
  'sessions',
  'jobs',
  'director',
]);

function allowedOf(owner: Owner): readonly Owner[] {
  if (owner === 'model') return [];
  if (owner === 'ports') return ['model'];
  if (owner === 'harness-contract' || owner === 'session-host-contract') return CONTRACTS;
  if (owner === 'cli') return OWNERS;
  const domain = DOMAINS.indexOf(owner);
  if (domain >= 0) return [...CONTRACTS, ...DOMAINS.slice(0, domain)];
  return ADAPTERS.includes(owner) || owner.startsWith('harness-') ? CONTRACTS : [];
}

const OWNER_BY_FILE: ReadonlyMap<string, Owner> = new Map(
  OWNERS.flatMap((owner) =>
    MODULES[owner].map((module): [string, Owner] => [`${module}${SOURCE_SUFFIX}`, owner]),
  ),
);

export function ownerOf(file: string): Owner | undefined {
  return OWNER_BY_FILE.get(file);
}

export function importsOf(text: string): readonly string[] {
  return [...new Set([...text.matchAll(IMPORT_FROM)].map((match) => match[1] ?? ''))];
}

export function resolvedOf(from: string, specifier: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
}

export function isUpward(from: Owner, to: Owner): boolean {
  return from !== to && !allowedOf(from).includes(to);
}

export function isShim(text: string): boolean {
  return SHIM_FORM.test(text.trim());
}

export function isMixed(text: string): boolean {
  return PACKAGE_EXPORT.test(text) && !isShim(text);
}

export interface LayerScan {
  readonly unowned: readonly string[];
  readonly missing: readonly string[];
  readonly upward: readonly string[];
  readonly shims: readonly string[];
  readonly mixed: readonly string[];
}

function filesWhere(
  sources: ReadonlyMap<string, string>,
  test: (text: string) => boolean,
): readonly string[] {
  return [...sources]
    .filter(([, text]) => test(text))
    .map(([file]) => file)
    .toSorted();
}

export function scanLayers(
  sources: ReadonlyMap<string, string>,
  ownerFor: (file: string) => Owner | undefined = ownerOf,
): LayerScan {
  const unowned: string[] = [];
  const missing: string[] = [];
  const upward: string[] = [];
  for (const [file, text] of sources) {
    const from = ownerFor(file);
    if (from === undefined) unowned.push(file);
    for (const specifier of importsOf(text)) {
      const target = resolvedOf(file, specifier);
      const to = sources.has(target) ? ownerFor(target) : undefined;
      if (!sources.has(target)) missing.push(`${file} -> ${specifier}`);
      else if (from !== undefined && to !== undefined && isUpward(from, to)) {
        upward.push(`${file} (${from}) -> ${target} (${to})`);
      }
    }
  }
  return {
    unowned: unowned.toSorted(),
    missing: missing.toSorted(),
    upward: upward.toSorted(),
    shims: filesWhere(sources, isShim),
    mixed: filesWhere(sources, isMixed),
  };
}

function filesUnder(root: string, folder: string): readonly string[] {
  return readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const relative = folder === '' ? entry.name : `${folder}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(root, relative);
    return entry.name.endsWith(SOURCE_SUFFIX) && relative !== BARREL ? [relative] : [];
  });
}

export function sourcesOf(root: string): ReadonlyMap<string, string> {
  return new Map(
    filesUnder(root, '')
      .toSorted()
      .map((file): [string, string] => [file, readFileSync(path.join(root, file), 'utf8')]),
  );
}
