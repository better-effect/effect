// The vocabulary check (DL-170, Q90, Q109): each meaning has one name, and this check enforces it.

/** The kinds of declared names that a vocabulary entry can ban. */
export type ScopeKind = 'export' | 'class' | 'member' | 'param' | 'literal' | 'subpath';

/** One place where an entry bans its names. */
export interface Scope {
  readonly kind: ScopeKind;
  /** Glob list on the owner name that declares the member or literal. */
  readonly of?: readonly string[];
  /** Glob list of owners that stay legal. */
  readonly except?: readonly string[];
  /** Package short names. */
  readonly package?: readonly string[];
}

/** One meaning with its chosen name and its banned synonyms. */
export interface VocabularyEntry {
  readonly meaning: string;
  readonly name: string;
  readonly banned: readonly string[];
  readonly bannedPattern?: RegExp;
  readonly allowed?: readonly string[];
  readonly context: string;
  readonly where: readonly Scope[];
  /** The decision ids that settled the name. */
  readonly decision: readonly string[];
}

/** The parsed vocabulary file. */
export interface Vocabulary {
  readonly g4Table: 'pending' | 'active';
  readonly decisions: Readonly<Record<string, string>>;
  readonly entries: readonly VocabularyEntry[];
}

/** One declared name. */
export interface Occurrence {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly owner?: string;
  readonly packages: readonly string[];
}

/** One declared name that an entry bans. */
export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly chosen: string;
  readonly decision: readonly string[];
}

/** Banned names that one file may keep until a date. */
export interface AllowEntry {
  readonly path: string;
  readonly names: readonly string[];
  readonly reason: string;
  readonly expires: string;
}

export const parseVocabulary: (text: string) => Vocabulary = () => {
  throw new Error('not implemented');
};

export const parseAllow: (text: string) => readonly AllowEntry[] = () => {
  throw new Error('not implemented');
};

export const surfaceOccurrences: (root: string) => readonly Occurrence[] = () => {
  throw new Error('not implemented');
};

export const specOccurrences: (root: string) => readonly Occurrence[] = () => {
  throw new Error('not implemented');
};

export const docOccurrences: (file: string, text: string) => readonly Occurrence[] = () => {
  throw new Error('not implemented');
};

export const subpathOccurrences: (root: string) => readonly Occurrence[] = () => {
  throw new Error('not implemented');
};

export const findBanned: (
  vocabulary: Vocabulary,
  occurrences: readonly Occurrence[],
) => readonly Finding[] = () => {
  throw new Error('not implemented');
};

export const applyAllow: (
  findings: readonly Finding[],
  allow: readonly AllowEntry[],
  today: string,
) => { readonly reported: readonly Finding[]; readonly tolerated: readonly Finding[] } = () => {
  throw new Error('not implemented');
};

export const renderTable: (vocabulary: Vocabulary) => string = () => {
  throw new Error('not implemented');
};

export const checkG4: (g4Text: string, table: string) => 'same' | 'differs' | 'absent' = () => {
  throw new Error('not implemented');
};

export const formatFinding: (finding: Finding) => string = () => {
  throw new Error('not implemented');
};

export const main: (
  args: readonly string[],
  cwd: string,
  today?: string,
) => Promise<number> = () => {
  throw new Error('not implemented');
};
