import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const CLAIMS_SRC = path.resolve(import.meta.dirname, '../src');
const PICK = '@better-effect/tools-pick';
const PURE_VALUES: readonly string[] = [
  'AUTHOR_STATES',
  'DECIDE_STATE',
  'GhRateLimitError',
  'OWN_HINT',
  'PICK_LIMIT',
  'REVIEW_STATES',
  'STAGE_ORDER',
  'URGENT_PRIORITIES',
  'WAIT_LABEL',
  'WORK_STATES',
  'PICKED_BY_PREFIX',
  'QUORUM_PICKS',
  'sameModelOrFamily',
  'topFamilyOf',
  'topRefusal',
  'askerVendor',
  'baseState',
  'candidates',
  'choose',
  'chooseWhole',
  'claimRef',
  'SKIPPED_KINDS',
  'PERSON_BUILT_LABEL',
  'isModelDecision',
  'issueOfPull',
  'mayDecide',
  'parkedP3',
  'priorityOf',
  'pullsByIssue',
  'startedOrder',
  'stateOf',
  'vendorOf',
];
const importFromPick = (): RegExp =>
  /^import\s+(type\s+)?\{([^}]*)\}\s+from\s+'@better-effect\/tools-pick';/gmu;

function valueImportsOf(text: string): readonly string[] {
  return Array.from(text.matchAll(importFromPick()))
    .filter((found) => found[1] === undefined)
    .flatMap((found) => (found[2] ?? '').split(','))
    .map((name) => name.trim())
    .filter((name) => name !== '' && !name.startsWith('type '));
}

function ioImportsOf(text: string): readonly string[] {
  return valueImportsOf(text).filter((name) => !PURE_VALUES.includes(name));
}

function sourcesOf(folder: string): readonly { readonly file: string; readonly text: string }[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({ file: name, text: readFileSync(path.join(folder, name), 'utf8') }));
}

describe('claims boundary: unit tests generated from this BDD description: Given the sources of the claims package, When their imports of the pick package are read, Then the package imports only the pure rules of pick as values, and none of the gh client, the cache, the token reads or the board loads, which the tracker adapter owns', () => {
  it('[CLB-01] no source of the claims package imports a value of pick that performs I/O (valid)', () => {
    const found = sourcesOf(CLAIMS_SRC).map((source) => [source.file, ioImportsOf(source.text)]);
    expect(found.filter(([, names]) => (names ?? []).length > 0)).toStrictEqual([]);
  });

  it('[CLB-02] the check names the I/O value that the old pickBoardSource imported (invalid)', () => {
    const old = `import {\n  GhRateLimitError,\n  cacheFolder,\n  choose,\n  fileStore,\n  loadBoard,\n  openCache,\n  readAuthToken,\n  tokenOf,\n  trackerDetails,\n} from '${PICK}';\nimport type { Cache, GhFailure, Pick } from '${PICK}';\n`;
    expect(ioImportsOf(old)).toStrictEqual([
      'cacheFolder',
      'fileStore',
      'loadBoard',
      'openCache',
      'readAuthToken',
      'tokenOf',
      'trackerDetails',
    ]);
  });

  it('[CLB-03] type-only imports and a source with no import of pick are not findings (exceptional)', () => {
    expect(ioImportsOf(`import type { Cache, Board } from '${PICK}';\n`)).toStrictEqual([]);
    expect(ioImportsOf('export const A = 1;\n')).toStrictEqual([]);
    expect(ioImportsOf(`import { type Board, choose } from '${PICK}';\n`)).toStrictEqual([]);
  });

  it('[CLB-04] the claims package no longer exports pickBoardSource, and the board source type comes from the ports package', () => {
    const candidates = readFileSync(path.join(CLAIMS_SRC, 'candidates.ts'), 'utf8');
    expect(candidates).not.toContain('pickBoardSource');
    const ports = readFileSync(path.join(CLAIMS_SRC, 'candidate-ports.ts'), 'utf8');
    expect(ports).toContain("from '@better-effect/zf-ports'");
  });
});
