import { parseJsonSync } from './airlocks/script-io.ts';
import { compileRegExp } from './airlocks/vocabulary-io.ts';
import {
  ALLOW_FILE,
  DECISION_ID,
  DEFAULT_WHERE,
  SCOPE_KINDS,
  VOCABULARY_FILE,
  fail,
  isRecord,
} from './vocabulary-model.ts';
import type {
  AllowEntry,
  Json,
  Scope,
  ScopeKind,
  Vocabulary,
  VocabularyEntry,
} from './vocabulary-model.ts';
import { isArray } from '@better-effect/kernel/guards';

const ALLOW_DATE: RegExp = /^(\d{4})-(\d{2})-(\d{2})$/u;
const GLOB_CHARACTERS: RegExp = /[*?[{]/u;
const QUOTED: RegExp = /^(['"])(.*)\1$/u;

function isStringList(value: unknown): value is readonly string[] {
  return isArray(value) && value.every((item) => typeof item === 'string');
}

function isScopeKind(value: unknown): value is ScopeKind {
  return SCOPE_KINDS.some((kind) => kind === value);
}

function parseJson(text: string, what: string): unknown {
  const read = parseJsonSync(text, what);
  if (read.kind === 'ok') return read.value;
  return fail(read.kind === 'failure' ? read.error.message : `${what} is not valid JSON`);
}

function requireText(source: Json, key: string, at: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return fail(`${at}: "${key}" must be a non-empty string`);
  }
  return value;
}

function optionalList(source: Json, key: string, at: string): readonly string[] | undefined {
  const value = source[key];
  if (value === undefined) return undefined;
  if (!isStringList(value)) return fail(`${at}: "${key}" must be a list of strings`);
  return value;
}

function parseScope(raw: unknown, at: string): Scope {
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const { kind } = raw;
  if (!isScopeKind(kind)) {
    return fail(`${at}: kind ${JSON.stringify(kind)} is not one of ${SCOPE_KINDS.join(', ')}`);
  }
  const of = optionalList(raw, 'of', at);
  const except = optionalList(raw, 'except', at);
  const packages = optionalList(raw, 'package', at);
  return {
    kind,
    ...(of === undefined ? {} : { of }),
    ...(except === undefined ? {} : { except }),
    ...(packages === undefined ? {} : { package: packages }),
  };
}

function parseWhere(raw: unknown, at: string): readonly Scope[] {
  if (raw === undefined) return DEFAULT_WHERE;
  if (!Array.isArray(raw)) return fail(`${at}: "where" must be a list of places`);
  return raw.map((item: unknown, index) => parseScope(item, `${at}: where[${String(index)}]`));
}

function parseDecision(text: string, at: string): readonly string[] {
  return text.split(',').map((part) => {
    const id = part.trim();
    if (!DECISION_ID.test(id)) {
      return fail(`${at}: decision id "${id}" is not DL-<n> or Q<n> with an optional letter`);
    }
    return id;
  });
}

function parsePattern(source: Json, at: string): RegExp | undefined {
  const text = source['bannedPattern'];
  if (text === undefined) return undefined;
  if (typeof text !== 'string') return fail(`${at}: "bannedPattern" must be a string`);
  const compiled = compileRegExp(text);
  if (compiled.kind === 'ok') return compiled.value;
  return fail(
    `${at}: "bannedPattern" is not a valid regular expression: ${compiled.kind === 'failure' ? compiled.error.message : text}`,
  );
}

function parseBanned(source: Json, at: string): readonly string[] {
  const banned = source['banned'];
  if (!isStringList(banned)) return fail(`${at}: "banned" must be a list of strings`);
  return banned;
}

export function unquoted(name: string): { readonly text: string; readonly quoted: boolean } {
  const match = QUOTED.exec(name);
  return match === null ? { text: name, quoted: false } : { text: match[2] ?? name, quoted: true };
}

function kindsThatCanMatch(name: string): readonly ScopeKind[] {
  if (unquoted(name).quoted) return ['literal'];
  if (name.includes('/')) return ['subpath'];
  return SCOPE_KINDS.filter((kind) => kind !== 'subpath');
}

function checkReachable(entry: VocabularyEntry, index: number): void {
  if (entry.where.length === 0) return;
  for (const name of entry.banned) {
    const kinds = kindsThatCanMatch(name);
    if (!entry.where.some((scope) => kinds.includes(scope.kind))) {
      fail(
        `banned name ${name} in entry ${String(index)} can match no scope: add a place of kind ${kinds.join(' or ')}`,
      );
    }
  }
}

function parseEntry(raw: unknown, index: number): VocabularyEntry {
  const at = `entry ${String(index)}`;
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const allowed = optionalList(raw, 'allowed', at);
  const pattern = parsePattern(raw, at);
  const entry: VocabularyEntry = {
    meaning: requireText(raw, 'meaning', at),
    name: requireText(raw, 'name', at),
    banned: parseBanned(raw, at),
    ...(pattern === undefined ? {} : { bannedPattern: pattern }),
    ...(allowed === undefined ? {} : { allowed }),
    context: requireText(raw, 'context', at),
    where: parseWhere(raw['where'], at),
    decision: parseDecision(requireText(raw, 'decision', at), at),
  };
  checkReachable(entry, index);
  return entry;
}

function parseDecisions(raw: unknown): Readonly<Record<string, string>> {
  if (!isRecord(raw)) return fail('"decisions" must be an object of id to summary');
  for (const [id, summary] of Object.entries(raw)) {
    if (!DECISION_ID.test(id) || typeof summary !== 'string') {
      fail(`"decisions": ${id} must be a DL-<n> or Q<n> id with a one-line summary`);
    }
  }
  return Object.fromEntries(
    Object.entries(raw).filter((pair): pair is [string, string] => typeof pair[1] === 'string'),
  );
}

function checkMeanings(entries: readonly VocabularyEntry[]): void {
  const first = new Map<string, number>();
  entries.forEach((entry, index) => {
    const key = entry.meaning.trim().toLowerCase();
    const earlier = first.get(key);
    if (earlier !== undefined) {
      fail(`duplicate meaning "${key}" at entries ${String(earlier)} and ${String(index)}`);
    }
    first.set(key, index);
  });
}

function checkDecisions(
  entries: readonly VocabularyEntry[],
  decisions: Readonly<Record<string, string>>,
): void {
  entries.forEach((entry, index) => {
    for (const id of entry.decision) {
      if (!(id in decisions)) fail(`unknown decision id ${id} in entry ${String(index)}`);
    }
  });
  const cited = new Set(entries.flatMap((entry) => entry.decision));
  for (const id of Object.keys(decisions)) {
    if (!cited.has(id)) fail(`unused decision id ${id}: remove it or cite it in an entry`);
  }
}

export function parseVocabulary(text: string): Vocabulary {
  const raw = parseJson(text, VOCABULARY_FILE);
  if (!isRecord(raw)) return fail(`${VOCABULARY_FILE} must hold an object`);
  if (raw['version'] !== 1) return fail('unsupported version: the vocabulary file is version 1');
  const g4Table = raw['g4Table'];
  if (g4Table !== 'pending' && g4Table !== 'active') {
    return fail('"g4Table" must be "pending" or "active"');
  }
  const rawEntries = raw['entries'];
  if (!Array.isArray(rawEntries)) return fail('"entries" must be a list');
  const entries = rawEntries.map((item: unknown, index) => parseEntry(item, index));
  const decisions = parseDecisions(raw['decisions']);
  checkMeanings(entries);
  checkDecisions(entries, decisions);
  return { g4Table, decisions, entries };
}

function isRealDate(text: string): boolean {
  const match = ALLOW_DATE.exec(text);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function parseAllowEntry(raw: unknown, index: number): AllowEntry {
  const at = `allow entry ${String(index)}`;
  if (!isRecord(raw)) return fail(`${at} must be an object`);
  const entryPath = requireText(raw, 'path', at);
  const names = isStringList(raw['names']) ? raw['names'] : undefined;
  const expires = requireText(raw, 'expires', at);
  if (GLOB_CHARACTERS.test(entryPath)) {
    fail(`${at}: "path" must be one exact file, not a pattern: ${entryPath}`);
  }
  if (names === undefined || names.length === 0 || names.some((name) => name.includes('*'))) {
    fail(`${at}: "names" must be a non-empty list of exact names without "*"`);
  }
  if (!isRealDate(expires)) fail(`${at}: "expires" must be a real UTC date written YYYY-MM-DD`);
  return {
    path: entryPath,
    names,
    reason: requireText(raw, 'reason', at),
    expires,
  };
}

export function parseAllow(text: string): readonly AllowEntry[] {
  const raw = parseJson(text, ALLOW_FILE);
  if (!Array.isArray(raw)) return fail(`${ALLOW_FILE} must hold a list`);
  return raw.map((item: unknown, index) => parseAllowEntry(item, index));
}
