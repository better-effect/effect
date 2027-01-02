import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

import { findBanned } from '../vocabulary-match.ts';
import { VocabularyError } from '../vocabulary-model.ts';
import type { Vocabulary } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';
import { specOccurrences, surfaceOccurrences } from '../vocabulary-surface.ts';
import {
  DURATION,
  DURATION_NAME,
  INDEX,
  makeRoot,
  places,
  RUN_OPTIONS,
  vocabularyOf,
  VOCABULARY,
  entry,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';
import type { Entry } from './support/vocabulary-check.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

useVocabularyFixtures();

function expectRejected(text: string, message: RegExp): void {
  expect(() => parseVocabulary(text)).toThrow(VocabularyError);
  expect(() => parseVocabulary(text)).toThrow(message);
}

function readRepo(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

const SEED: readonly string[] =
  `airlock: DL-05 DL-72; TimeoutLimitError: DL-144 Q51; asResult: DL-153;
retryOnError: DL-156; retryIf: DL-156; @better-effect/core: DL-166; ${DURATION_NAME}: DL-168;
KeyValueStore: DL-171 Q69; fromCallback: DL-174; experimental: DL-179; withSpan: Q53 Q99; unwrap: Q52;
memo: Q54; Topic: Q55; Channel: Q56; Gate: Q57; Ok, Err, ok(), err(), 'failure': Q58; RunOptions: Q59;
map: Q60; jitter: Q62; assertOk: Q64; assertFailure: Q64; setTime: Q65; whenEmpty: Q66; delete: Q67;
generateText, generateObject, streamText: Q70; McpUnsupportedError: Q71; McpLimitError: Q71;
McpValidationError: Q71; toTool: Q72; toMcpTool: Q72; IoErrorKind: Q73b; DatagramSocketFailure: Q73c;
GeolocationFailure: Q73d; toGeolocationFailure: Q73d; DnsError: Q73e; toDnsError: Q73e;
AsymmetricAlgorithm: Q74; JwsAlgorithm: Q74; RegisteredClaims: Q74; WorkloadIdentityOptions: Q74`.split(
    /;\s+/u,
  );

const broken = (change: Entry): string => vocabularyOf([RUN_OPTIONS, { ...DURATION, ...change }]);

const BROKEN_FILES: readonly (readonly [string, string, RegExp])[] = [
  ['invalid JSON', '{', /json/iu],
  ['"version" 2', vocabularyOf([RUN_OPTIONS], { version: 2 }), /version/u],
  ['an entry without "meaning"', broken({ meaning: undefined }), /entry 1\b.*meaning/su],
  ['an entry without "name"', broken({ name: undefined }), /entry 1\b.*name/su],
  ['an entry without "banned"', broken({ banned: undefined }), /entry 1\b.*banned/su],
  ['an entry without "decision"', broken({ decision: undefined }), /entry 1\b.*decision/su],
  ['"banned" that is not a string list', broken({ banned: [7] }), /entry 1\b.*banned/su],
  ['the pattern "(("', broken({ bannedPattern: '((' }), /entry 1\b.*bannedPattern/su],
  [
    'the decision id "DL5"',
    broken({ decision: 'DL5' }),
    /entry 1\b.*decision|decision.*entry 1\b/su,
  ],
  ['no "g4Table"', vocabularyOf([RUN_OPTIONS], { g4Table: undefined }), /g4Table/u],
  ['"g4Table" "on"', vocabularyOf([RUN_OPTIONS], { g4Table: 'on' }), /g4Table/u],
];

const BAD_PLACES: readonly (readonly [string, Entry, RegExp])[] = [
  [
    "the quoted name 'TimeoutError' banned for members only",
    entry("'TimeoutError'", [{ kind: 'member' }]),
    /banned name .?TimeoutError.? in entry 0 can match no scope/u,
  ],
  [
    'the name "@better-effect/core/types" banned with no subpath place',
    entry('@better-effect/core/types', [{ kind: 'export' }]),
    /banned name .?@better-effect\/core\/types.? in entry 0 can match no scope/u,
  ],
  ['a place of the unknown kind "flag"', entry('x', [{ kind: 'flag' }]), /flag|kind/u],
];

describe('vocabulary file', () => {
  it('[V-01] a valid vocabulary file is read in order (valid)', () => {
    const vocabulary = parseVocabulary(
      vocabularyOf([{ ...RUN_OPTIONS, decision: 'Q59, DL-170' }, DURATION]),
    );

    expect(vocabulary.entries.map((item) => item.name)).toEqual(['RunOptions', DURATION_NAME]);
    expect(vocabulary.entries[0]?.decision).toEqual(['Q59', 'DL-170']);
    expect(vocabulary.entries[1]?.bannedPattern).toBeInstanceOf(RegExp);
    expect(vocabulary.entries[1]?.bannedPattern?.flags).toBe('u');
    expect(vocabulary.entries[0]?.where).toEqual([
      { kind: 'export' },
      { kind: 'class' },
      { kind: 'member' },
      { kind: 'param' },
    ]);
    expect(vocabulary.g4Table).toBe('pending');
    expect(parseVocabulary(vocabularyOf([RUN_OPTIONS], { g4Table: 'active' })).g4Table).toBe(
      'active',
    );
  });

  for (const [defect, text, message] of BROKEN_FILES) {
    it(`[V-02] a file with ${defect} is rejected (invalid)`, () => {
      expectRejected(text, message);
    });
  }

  it('[V-03] two entries with one meaning are rejected (invalid)', () => {
    const twin = { ...DURATION, meaning: '  The Options of a RUN ' };

    expectRejected(
      vocabularyOf([RUN_OPTIONS, twin]),
      /duplicate meaning "\s*the options of a run\s*" at entries 0 and 1/iu,
    );
  });

  it('[V-04] the decision ids and the entries must match (invalid)', () => {
    expectRejected(
      vocabularyOf([RUN_OPTIONS], { decisions: {} }),
      /unknown decision id Q59 in entry 0/u,
    );
    expectRejected(
      vocabularyOf([RUN_OPTIONS], { decisions: { Q59: 'used', Q60: 'unused' } }),
      /unused decision id Q60/u,
    );
  });

  for (const [defect, item, message] of BAD_PLACES) {
    it(`[V-05] an entry with ${defect} is rejected (invalid)`, () => {
      expectRejected(vocabularyOf([item]), message);
    });
  }

  it('[V-06] the committed vocabulary holds the seed of decided names (valid)', () => {
    const text = readRepo(VOCABULARY);
    const vocabulary: Vocabulary = parseVocabulary(text);
    const cited = (item: Vocabulary['entries'][number]): boolean =>
      item.decision.length > 0 && item.decision.every((id) => id in vocabulary.decisions);
    const missing = SEED.filter((row) => {
      const at = row.lastIndexOf(': ');
      const ids = row.slice(at + 2).split(' ');
      return !vocabulary.entries.some(
        (item) => item.name === row.slice(0, at) && ids.every((id) => item.decision.includes(id)),
      );
    });

    expect(SEED).toHaveLength(41);
    expect(missing).toEqual([]);
    expect(vocabulary.entries.filter((item) => !cited(item))).toEqual([]);
  });
});

const SYNC_SPEC = 'docs/specs/api-sources/sync.d.ts';
const WHEN_EMPTY = '  whenEmpty(signal?: AbortSignal): Promise<void>;';
const OLD_WAIT = /\bidle\(|`idle`/u;

const WAIT_FILES: readonly string[] = [
  'docs/conversion/C09-effect-core-02.md',
  'docs/specs/api-spec-all.md',
  'docs/specs/behaviour-spec-all.md',
  'docs/specs/behaviour-ledger-all.jsonl',
];

function awaitEmptyTarget(module: string): string | undefined {
  return readRepo(`docs/migration/exports/effect/${module}.md`)
    .split('\n')
    .find((line) => line.startsWith('| <a id="awaitEmpty"></a>'))
    ?.split('|')[4]
    ?.trim();
}

describe('the wait of a task map and a task slot', () => {
  it('[TWE-01] the committed vocabulary bans idle and awaitEmpty on both types only (valid and invalid)', () => {
    const root = makeRoot({
      demo: [
        'export interface TaskMap { idle(): void; whenEmpty(): void }',
        'export interface TaskSlot { awaitEmpty(): void; idle(): void }',
        'export interface PoolOptions { idle: number }',
        '',
      ].join('\n'),
    });

    const findings = findBanned(parseVocabulary(readRepo(VOCABULARY)), surfaceOccurrences(root));

    expect(places(findings)).toStrictEqual([
      `${INDEX}:1 idle`,
      `${INDEX}:2 awaitEmpty`,
      `${INDEX}:2 idle`,
    ]);
    expect(findings.map((found) => found.chosen)).toStrictEqual([
      'whenEmpty',
      'whenEmpty',
      'whenEmpty',
    ]);
  });

  it('[TWE-02] the sync spec declares whenEmpty with a signal on both types, and no idle', () => {
    const members = specOccurrences(REPO_ROOT).filter(
      (found) => found.file === SYNC_SPEC && found.kind === 'member',
    );
    const ownersOf = (name: string): readonly string[] =>
      members
        .filter((found) => found.name === name)
        .map((found) => String(found.owner))
        .toSorted((left, right) => left.localeCompare(right));

    expect(ownersOf('whenEmpty')).toStrictEqual(['TaskMap', 'TaskSlot']);
    expect(ownersOf('idle')).toStrictEqual([]);
    expect(
      readRepo(SYNC_SPEC)
        .split('\n')
        .filter((line) => line === WHEN_EMPTY),
    ).toStrictEqual([WHEN_EMPTY, WHEN_EMPTY]);
  });

  it('[TWE-03] the export pages send awaitEmpty to whenEmpty', () => {
    expect([awaitEmptyTarget('FiberHandle'), awaitEmptyTarget('FiberMap')]).toStrictEqual([
      '`await slot.whenEmpty(signal)`',
      '`await tasks.whenEmpty(signal)`',
    ]);
  });

  for (const file of WAIT_FILES) {
    it(`[TWE-04] ${file} does not name the old wait`, () => {
      expect(
        readRepo(file)
          .split('\n')
          .filter((line) => OLD_WAIT.test(line)),
      ).toStrictEqual([]);
    });
  }
});
