import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env } from 'node:process';
import { panic } from '@better-effect/core';
import { gitSync } from '@better-effect/tools-io/git';
import { EXIT_SETUP } from './changed-lint-files.ts';
import { BASE_FLAG, baseOf, touchedGate } from './touched-gate.ts';
import { checkVocabulary } from './airlocks/vocabulary-io.ts';
import { docOccurrences, subpathOccurrences } from './vocabulary-docs.ts';
import { findBanned, formatFinding, matchesGlob } from './vocabulary-match.ts';
import {
  EXCLUDED_DOCS,
  G4_FILE,
  G4_HEADING,
  G4_ISSUE,
  TABLE_FILE,
  VOCABULARY_FILE,
  fail,
} from './vocabulary-model.ts';
import type { Occurrence, Vocabulary } from './vocabulary-model.ts';
import { parseVocabulary } from './vocabulary-parse.ts';
import { specOccurrences, surfaceOccurrences } from './vocabulary-surface.ts';
import { checkG4, renderTable } from './vocabulary-table.ts';

export {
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
  Finding,
  Occurrence,
  Scope,
  ScopeKind,
  Vocabulary,
  VocabularyEntry,
} from './vocabulary-model.ts';
export { docOccurrences, subpathOccurrences } from './vocabulary-docs.ts';
export { findBanned, formatFinding } from './vocabulary-match.ts';
export { parseVocabulary } from './vocabulary-parse.ts';
export { specOccurrences, surfaceOccurrences } from './vocabulary-surface.ts';
export { checkG4, renderTable } from './vocabulary-table.ts';

const LLMS_FILE = /(^|\/)llms[^/]*\.txt$/u;
const DOC_FILE = /^docs\/.*\.md$/u;

function trackedDocuments(root: string): readonly string[] {
  const listed = gitSync(root, ['ls-files', '-z']);
  if (listed.kind !== 'ok') {
    return fail(
      `listing the tracked files failed in ${root}: the vocabulary check reads the tracked documents`,
    );
  }
  return listed.value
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

function load(root: string): Vocabulary {
  const vocabularyText = readIfPresent(path.join(root, VOCABULARY_FILE));
  if (vocabularyText === undefined) {
    return fail(`${VOCABULARY_FILE} is missing: the vocabulary check reads it`);
  }
  return parseVocabulary(vocabularyText);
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

function scanRoot(root: string, vocabulary: Vocabulary, base: string): number {
  const occurrences = [
    ...surfaceOccurrences(root),
    ...specOccurrences(root),
    ...documentOccurrences(root),
    ...subpathOccurrences(root),
  ];
  const review = vocabulary.entries.filter((entry) => entry.where.length === 0).length;
  console.log(`${String(occurrences.length)} names, ${String(review)} entries are review only`);
  return touchedGate({
    label: 'vocabulary',
    findings: findBanned(vocabulary, occurrences),
    format: formatFinding,
    root,
    base,
    environment: env,
  });
}

function execute(args: readonly string[], root: string): number {
  const vocabulary = load(root);
  const table = renderTable(vocabulary);
  if (args.includes('--write')) {
    const file = path.join(root, TABLE_FILE);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, table);
    console.log(`wrote ${TABLE_FILE}`);
    return 0;
  }
  const scanned = scanRoot(root, vocabulary, baseOf(args));
  const fresh = checkTable(root, table);
  const mirrored = checkGlossary(root, vocabulary, table);
  if (scanned === EXIT_SETUP) return EXIT_SETUP;
  return scanned === 0 && fresh && mirrored ? 0 : 1;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const baseAt = args.indexOf(BASE_FLAG);
  const unknown = args.filter(
    (arg, at) => arg !== '--write' && arg !== BASE_FLAG && !(baseAt !== -1 && at === baseAt + 1),
  );
  if (unknown.length > 0) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return Promise.resolve(2);
  }
  const done = checkVocabulary(() => execute(args, cwd));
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
