import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { panic } from '@better-effect/core';
import { checkVocabulary } from './airlocks/vocabulary-io.ts';
import { docOccurrences, subpathOccurrences } from './vocabulary-docs.ts';
import { applyAllow, findBanned, formatFinding, isLive, matchesGlob } from './vocabulary-match.ts';
import {
  ALLOW_FILE,
  EXCLUDED_DOCS,
  G4_FILE,
  G4_HEADING,
  G4_ISSUE,
  TABLE_FILE,
  VOCABULARY_FILE,
  fail,
} from './vocabulary-model.ts';
import type { AllowEntry, Finding, Occurrence, Vocabulary } from './vocabulary-model.ts';
import { parseAllow, parseVocabulary } from './vocabulary-parse.ts';
import { specOccurrences, surfaceOccurrences } from './vocabulary-surface.ts';
import { checkG4, renderTable } from './vocabulary-table.ts';

export {
  ALLOW_FILE,
  CODE_FENCES,
  DECISION_ID,
  DEFAULT_WHERE,
  EXCLUDED_DOCS,
  G4_FILE,
  G4_HEADING,
  G4_ISSUE,
  G4_SETTINGS,
  PACKAGE_PREFIX,
  REVIEW_ONLY,
  SCOPE_KINDS,
  SOURCE_CONDITION,
  SPEC_FOLDER,
  SURFACE_SOURCE,
  TABLE_FILE,
  VOCABULARY_FILE,
  VocabularyError,
} from './vocabulary-model.ts';
export type {
  AllowEntry,
  Finding,
  Occurrence,
  Scope,
  ScopeKind,
  Vocabulary,
  VocabularyEntry,
} from './vocabulary-model.ts';
export { docOccurrences, subpathOccurrences } from './vocabulary-docs.ts';
export { applyAllow, findBanned, formatFinding } from './vocabulary-match.ts';
export { parseAllow, parseVocabulary } from './vocabulary-parse.ts';
export { specOccurrences, surfaceOccurrences } from './vocabulary-surface.ts';
export { checkG4, renderTable } from './vocabulary-table.ts';

const LLMS_FILE: RegExp = /(^|\/)llms[^/]*\.txt$/u;
const DOC_FILE: RegExp = /^docs\/.*\.md$/u;

function trackedDocuments(root: string): readonly string[] {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (listed.status !== 0) {
    return fail(
      `listing the tracked files failed in ${root}: the vocabulary check reads the tracked documents`,
    );
  }
  return listed.stdout
    .split('\0')
    .filter((file) => DOC_FILE.test(file) || LLMS_FILE.test(file))
    .filter((file) => !matchesGlob(EXCLUDED_DOCS, file));
}

function documentOccurrences(root: string): readonly Occurrence[] {
  return trackedDocuments(root).flatMap((file) => {
    const where = path.join(root, file);
    return existsSync(where) ? docOccurrences(file, readFileSync(where, 'utf8')) : [];
  });
}

function readIfPresent(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

interface Inputs {
  readonly vocabulary: Vocabulary;
  readonly allow: readonly AllowEntry[];
}

function load(root: string): Inputs {
  const vocabularyText = readIfPresent(path.join(root, VOCABULARY_FILE));
  if (vocabularyText === undefined) {
    return fail(`${VOCABULARY_FILE} is missing: the vocabulary check reads it`);
  }
  const allowText = readIfPresent(path.join(root, ALLOW_FILE));
  return {
    vocabulary: parseVocabulary(vocabularyText),
    allow: allowText === undefined ? [] : parseAllow(allowText),
  };
}

function reportAllow(
  allow: readonly AllowEntry[],
  findings: readonly Finding[],
  today: string,
): void {
  allow.forEach((entry, index) => {
    const at = String(index);
    if (!isLive(entry, today)) {
      console.error(`vocabulary allow entry ${at} expired on ${entry.expires}`);
      return;
    }
    console.error(
      `warning: vocabulary allow entry ${at} (${entry.path}) tolerates ${entry.names.join(', ')} until ${entry.expires}: ${entry.reason}`,
    );
    for (const name of entry.names) {
      const used = findings.some((found) => found.file === entry.path && found.name === name);
      if (!used) console.log(`notice: allow entry ${at} name ${name} matched nothing`);
    }
  });
}

function checkTable(root: string, table: string): boolean {
  if (readIfPresent(path.join(root, TABLE_FILE)) === table) return true;
  console.error(`${TABLE_FILE} is stale: run node tools/scripts/vocabulary-check.ts --write`);
  return false;
}

function checkGlossary(root: string, vocabulary: Vocabulary, table: string): boolean {
  const state = checkG4(readIfPresent(path.join(root, G4_FILE)) ?? '', table);
  const active = vocabulary.g4Table === 'active';
  if (state === 'differs') {
    console.error(
      `${G4_FILE}: the "${G4_HEADING}" differs from ${TABLE_FILE}: paste the generated table into Drive G4`,
    );
    return false;
  }
  if (state === 'absent' && active) {
    console.error(`G4 has no "${G4_HEADING}": it is required once g4Table is "active"`);
    return false;
  }
  if (state === 'absent') {
    console.log(
      `notice: G4 has no "${G4_HEADING}" yet: paste ${TABLE_FILE} into Drive G4 (${G4_ISSUE})`,
    );
  } else if (!active) {
    console.log(`notice: G4 mirrors the vocabulary table: set g4Table to "active" (${G4_ISSUE})`);
  }
  return true;
}

function scanRoot(root: string, inputs: Inputs, today: string): boolean {
  const occurrences = [
    ...surfaceOccurrences(root),
    ...specOccurrences(root),
    ...documentOccurrences(root),
    ...subpathOccurrences(root),
  ];
  const findings = findBanned(inputs.vocabulary, occurrences);
  const { reported, tolerated } = applyAllow(findings, inputs.allow, today);
  for (const finding of reported) console.error(formatFinding(finding));
  reportAllow(inputs.allow, findings, today);
  const review = inputs.vocabulary.entries.filter((entry) => entry.where.length === 0).length;
  console.log(
    `vocabulary: ${String(occurrences.length)} names, ${String(reported.length)} findings, ${String(tolerated.length)} tolerated`,
  );
  console.log(`${String(review)} entries are review only`);
  return reported.length === 0 && inputs.allow.every((entry) => isLive(entry, today));
}

function execute(args: readonly string[], root: string, today: string): number {
  const inputs = load(root);
  const table = renderTable(inputs.vocabulary);
  if (args.includes('--write')) {
    const file = path.join(root, TABLE_FILE);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, table);
    console.log(`wrote ${TABLE_FILE}`);
    return 0;
  }
  const clean = scanRoot(root, inputs, today);
  const fresh = checkTable(root, table);
  const mirrored = checkGlossary(root, inputs.vocabulary, table);
  return clean && fresh && mirrored ? 0 : 1;
}

export async function main(
  args: readonly string[],
  cwd: string,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<number> {
  const unknown = args.filter((arg) => arg !== '--write');
  if (unknown.length > 0) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return Promise.resolve(2);
  }
  const done = checkVocabulary(() => execute(args, cwd, today));
  if (done.kind === 'failure') {
    console.error(done.error.message);
    return Promise.resolve(2);
  }
  if (done.kind === 'defect') return panic(done.defect);
  return Promise.resolve(done.value);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
