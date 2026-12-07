import { checkRepository, publicEntries, readPublicApi } from '../../lint-api.ts';
import type { ApiFinding, ApiRule } from '../../lint-api.ts';
import { mirroredDeclarations } from '../../lint-api/mirrors-tag.ts';
import type { MirroredDeclaration } from '../../lint-api/mirrors-tag.ts';
import { createFixtureRoot } from './lint-api-root.ts';
import { SOURCES } from './lint-api-sources.ts';

export const CHECK_TIMEOUT_MS = 60_000;

export const PACKAGE = '@better-effect/demo';

export const INDEX_FILE = 'packages/demo/src/index.ts';

export const TAGGED = '/** @mirrors keyv */';

export const EMPTY_TAG = '/** @mirrors */';

export const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

export const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

export const mirrored = (root: string): readonly MirroredDeclaration[] =>
  mirroredDeclarations(readPublicApi(root, publicEntries(root), SOURCES));

export const check = (root: string, ...rules: readonly ApiRule[]): readonly ApiFinding[] =>
  checkRepository(root, rules, SOURCES).findings;

export interface ProbeEntry {
  readonly name: string;
  readonly line: number;
  readonly file?: string;
  readonly packageName?: string;
  readonly subpath?: string;
  readonly exportName?: string;
}

export function ownerOf(name: string): string {
  const dot = name.indexOf('.');
  return dot === -1 ? name : name.slice(0, dot);
}

export function probeFinding(entry: ProbeEntry): ApiFinding {
  const { name, line, file = INDEX_FILE, subpath = '.', exportName = ownerOf(name) } = entry;
  const { packageName = PACKAGE } = entry;
  const message = 'reported by the probe';
  return { rule: 'probe', packageName, subpath, exportName, file, line, name, message };
}

export const probe = (...entries: readonly ProbeEntry[]): ApiRule => ({
  id: 'probe',
  check: () => entries.map(probeFinding),
});

export const namesOf = (findings: readonly ApiFinding[]): readonly string[] =>
  findings.map(({ name }) => name);

export const places = (
  findings: readonly ApiFinding[],
): readonly Pick<ApiFinding, 'rule' | 'name' | 'line'>[] =>
  findings.map(({ rule, name, line }) => ({ rule, name, line }));

export const NO_FINDING: ApiFinding = Object.freeze({
  rule: '',
  packageName: '',
  subpath: '',
  exportName: '',
  file: '',
  line: 0,
  name: '',
  message: 'there is no finding',
});

export const first = (findings: readonly ApiFinding[]): ApiFinding => findings[0] ?? NO_FINDING;

export const mirroredKv = (subpath: string): MirroredDeclaration => ({
  packageName: PACKAGE,
  subpath,
  name: 'Kv',
  target: 'keyv',
  file: INDEX_FILE,
  line: 2,
});
