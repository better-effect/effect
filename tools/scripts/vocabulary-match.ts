import type {
  AllowEntry,
  Finding,
  Occurrence,
  Scope,
  Vocabulary,
  VocabularyEntry,
} from './vocabulary-model.ts';
import { unquoted } from './vocabulary-parse.ts';

const GLOB_SPECIALS: RegExp = /[.+?^${}()|[\]\\]/gu;

function globRegExp(glob: string): RegExp {
  return new RegExp(`^${glob.replaceAll(GLOB_SPECIALS, '\\$&').replaceAll('*', '.*')}$`, 'u');
}

export function matchesGlob(globs: readonly string[], text: string): boolean {
  return globs.some((glob) => globRegExp(glob).test(text));
}

function ownerAccepted(scope: Scope, owner: string | undefined): boolean {
  if (scope.of !== undefined && (owner === undefined || !matchesGlob(scope.of, owner)))
    return false;
  return !(scope.except !== undefined && owner !== undefined && matchesGlob(scope.except, owner));
}

function scopeAccepts(scope: Scope, occurrence: Occurrence): boolean {
  if (scope.kind !== occurrence.kind || !ownerAccepted(scope, occurrence.owner)) return false;
  const wanted = scope.package;
  return wanted === undefined || occurrence.packages.some((name) => wanted.includes(name));
}

function nameBanned(entry: VocabularyEntry, occurrence: Occurrence): boolean {
  const { name, kind } = occurrence;
  if (entry.allowed?.includes(name) === true) return false;
  const listed = entry.banned.some((banned) => {
    const parts = unquoted(banned);
    return parts.text === name && (!parts.quoted || kind === 'literal');
  });
  return listed || entry.bannedPattern?.test(name) === true;
}

function comparePlace(left: Finding, right: Finding): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1;
  if (left.line !== right.line) return left.line - right.line;
  if (left.name === right.name) return 0;
  return left.name < right.name ? -1 : 1;
}

export function findBanned(
  vocabulary: Vocabulary,
  occurrences: readonly Occurrence[],
): readonly Finding[] {
  const found = new Map<string, Finding>();
  for (const [index, entry] of vocabulary.entries.entries()) {
    for (const occurrence of occurrences) {
      const key = `${String(index)}|${occurrence.file}|${String(occurrence.line)}|${String(occurrence.column)}|${occurrence.name}`;
      const matches =
        !found.has(key) &&
        nameBanned(entry, occurrence) &&
        entry.where.some((scope) => scopeAccepts(scope, occurrence));
      if (matches) {
        found.set(key, {
          file: occurrence.file,
          line: occurrence.line,
          kind: occurrence.kind,
          name: occurrence.name,
          chosen: entry.name,
          decision: entry.decision,
        });
      }
    }
  }
  return [...found.values()].toSorted(comparePlace);
}

export function isLive(entry: AllowEntry, today: string): boolean {
  return entry.expires >= today;
}

export function applyAllow(
  findings: readonly Finding[],
  allow: readonly AllowEntry[],
  today: string,
): { readonly reported: readonly Finding[]; readonly tolerated: readonly Finding[] } {
  const live = allow.filter((entry) => isLive(entry, today));
  const isTolerated = (finding: Finding): boolean =>
    live.some((entry) => entry.path === finding.file && entry.names.includes(finding.name));
  return {
    reported: findings.filter((finding) => !isTolerated(finding)),
    tolerated: findings.filter(isTolerated),
  };
}

export function formatFinding(finding: Finding): string {
  const { file, line, name, chosen, decision } = finding;
  return `${file}:${String(line)}: vocabulary ${name}: use ${chosen} (${decision.join(', ')})`;
}
