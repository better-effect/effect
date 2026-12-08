import { NamedError, err } from '@better-effect/core';
import { valueOrThrow } from './airlocks/unwrap-edge.ts';

export type ScopeKind = 'export' | 'class' | 'member' | 'param' | 'literal' | 'subpath';

export interface Scope {
  readonly kind: ScopeKind;
  readonly of?: readonly string[];
  readonly except?: readonly string[];
  readonly package?: readonly string[];
}

export interface VocabularyEntry {
  readonly meaning: string;
  readonly name: string;
  readonly banned: readonly string[];
  readonly bannedPattern?: RegExp;
  readonly allowed?: readonly string[];
  readonly context: string;
  readonly where: readonly Scope[];
  readonly decision: readonly string[];
}

export interface Vocabulary {
  readonly g4Table: 'pending' | 'active';
  readonly decisions: Readonly<Record<string, string>>;
  readonly entries: readonly VocabularyEntry[];
}

export interface Occurrence {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly owner?: string;
  readonly packages: readonly string[];
}

export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly chosen: string;
  readonly decision: readonly string[];
}

export interface AllowEntry {
  readonly path: string;
  readonly names: readonly string[];
  readonly reason: string;
  readonly expires: string;
}

export const VOCABULARY_FILE = 'tools/scripts/vocabulary.json';

export const ALLOW_FILE = 'tools/scripts/vocabulary-allow.json';

export const TABLE_FILE = 'docs/naming/vocabulary-table.md';

export const G4_FILE = 'docs/architecture/arc42/G4-glossary.md';

export const G4_HEADING = '### Vocabulary table';

export const SPEC_FOLDER = 'docs/specs/api-sources';

export const SOURCE_CONDITION = '@better-effect/source';

export const PACKAGE_PREFIX = '@better-effect/';

export const CODE_FENCES: readonly string[] = [
  'ts',
  'typescript',
  'tsx',
  'js',
  'javascript',
  'jsx',
];

export const DEFAULT_WHERE: readonly Scope[] = [
  { kind: 'export' },
  { kind: 'class' },
  { kind: 'member' },
  { kind: 'param' },
];

export const EXCLUDED_DOCS: readonly string[] = ['docs/naming-audit/**'];

export const DECISION_ID: RegExp = /^(DL-\d+|Q\d+[a-z]?)$/u;

export const SCOPE_KINDS: readonly ScopeKind[] = [
  'export',
  'class',
  'member',
  'param',
  'literal',
  'subpath',
];

export const REVIEW_ONLY = 'review only';

export const G4_SETTINGS: readonly string[] = ['pending', 'active'];

export const G4_ISSUE = '#829';

export const SURFACE_SOURCE: RegExp = /^packages\/[^/]+\/src\//u;

export class VocabularyError extends NamedError('VocabularyError')<{ readonly message: string }> {}

export type Json = Readonly<Record<string, unknown>>;

export function fail(message: string): never {
  return valueOrThrow(err(new VocabularyError({ message })));
}

export function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
