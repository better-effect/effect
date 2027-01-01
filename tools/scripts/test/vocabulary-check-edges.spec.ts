import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { panic, settleSync } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { parseJsonSync } from '@better-effect/tools-io/script-io';
import { main } from '../vocabulary-check.ts';
import { VocabularyError } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { useIsolatedGit } from '@better-effect/tools-test-support/git-environment';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const VOCABULARY = 'tools/scripts/vocabulary.json';
const EXIT_FAILED_INPUT = 2;
const NOT_JSON = '{ not json';
const NOT_PATTERN = '(';
const PROJECT_FILE = path.join(import.meta.dirname, '..', '..', 'project.json');
const CORE_BUILD = [{ projects: ['core'], target: 'build' }];
const DEMO_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  exports: {
    '.': { '@better-effect/source': './src/index.ts' },
  },
});

const ENTRY: Readonly<Record<string, unknown>> = {
  meaning: 'the meaning of a case',
  name: 'chosen',
  banned: ['rejected'],
  context: 'a case',
  decision: 'DL-170',
};

function vocabularyText(entry: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({
    version: 1,
    g4Table: 'pending',
    decisions: { 'DL-170': 'decision DL-170' },
    entries: [{ ...ENTRY, ...entry }],
  });
}

function writeUnder(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const output = useConsoleCapture();
useIsolatedGit();

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'vocabulary-edges-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('vocabulary check edges', () => {
  it('[V-33] [regression] an unknown option ends the run with exit 2 and names it on stderr (invalid)', async () => {
    expect(await main(['--bogus', '--other'], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toStrictEqual(['unknown option: --bogus --other']);
    expect(output.logs).toStrictEqual([]);
  });

  it('[V-34] [regression] a root without the vocabulary file ends the run with exit 2 and names the file (invalid)', async () => {
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toStrictEqual([
      `${VOCABULARY} is missing: the vocabulary check reads it`,
    ]);
    expect(output.logs).toStrictEqual([]);
  });

  it('[V-35] [regression] a vocabulary file that is not JSON ends the run with exit 2 and the JSON message (invalid)', async () => {
    writeUnder(root, VOCABULARY, NOT_JSON);
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toHaveLength(1);
    expect(output.errors[0]).toBe(`${VOCABULARY} is not valid JSON`);
    expect(output.logs).toStrictEqual([]);
  });

  it('[ACL-50] [regression] a vocabulary error from the parse ends the run with exit 2 and its message (invalid)', async () => {
    writeUnder(root, VOCABULARY, vocabularyText({ bannedPattern: NOT_PATTERN }));
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toHaveLength(1);
    expect(output.errors[0]).toMatch(
      /^entry 0: "bannedPattern" is not a valid regular expression/u,
    );
  });

  it('[V-36] [regression] a bannedPattern that is not a regular expression is rejected with the pattern message (invalid)', async () => {
    const text = vocabularyText({ bannedPattern: NOT_PATTERN });
    expect(() => parseVocabulary(text)).toThrow(VocabularyError);
    expect(() => parseVocabulary(text)).toThrow(
      /^entry 0: "bannedPattern" is not a valid regular expression: .+/u,
    );
    writeUnder(root, VOCABULARY, text);
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toStrictEqual([
      'entry 0: "bannedPattern" is not a valid regular expression: Invalid regular expression: /(/u: Unterminated group',
    ]);
  });

  it('[V-37] [regression] parseVocabulary throws a VocabularyError, an Error named VocabularyError, synchronously (exceptional)', () => {
    expect(() => parseVocabulary(NOT_JSON)).toThrow(VocabularyError);
    const settled = settleSync(() => parseVocabulary(NOT_JSON));
    expect(
      settled.kind === 'defect' && settled.defect instanceof Error ? settled.defect.name : '',
    ).toBe('VocabularyError');
    expect(() => parseVocabulary(NOT_JSON)).toThrow(/is not valid JSON/u);
    expect(VocabularyError.prototype).toBeInstanceOf(Error);
  });

  it('[V-38] [regression] a root that is not a Git repository ends the run with exit 2 and names the tracked-file listing (exceptional)', async () => {
    writeUnder(root, VOCABULARY, vocabularyText());
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toStrictEqual([
      `listing the tracked files failed in ${root}: the vocabulary check reads the tracked documents`,
    ]);
  });

  it('[V-39] [regression] an error that is not a VocabularyError is thrown from main and not turned into an exit code (exceptional)', async () => {
    mkdirSync(path.join(root, VOCABULARY), { recursive: true });
    await expect(async () => main([], root)).rejects.toThrow(/EISDIR/u);
    expect(output.errors).toStrictEqual([]);
    expect(output.logs).toStrictEqual([]);
  });

  it('[V-41] [regression] a console.log panic during --write rejects main with that same error (exceptional)', async () => {
    const thrown = new RangeError('write log');
    thrown.name = 'VocabularyError';
    writeUnder(root, VOCABULARY, vocabularyText());
    rs.spyOn(console, 'log').mockImplementation(() => panic(thrown));
    await expect(main(['--write'], root)).rejects.toBe(thrown);
    expect(output.errors).toStrictEqual([]);
  });

  it('[V-42] [regression] a source package with no tsconfig.base.json ends with exit 2 and the compilerOptions message (invalid)', async () => {
    writeUnder(root, VOCABULARY, vocabularyText());
    writeUnder(root, 'packages/demo/package.json', DEMO_MANIFEST);
    writeUnder(root, 'packages/demo/src/index.ts', 'export const kept = 1;\n');
    expect(await main([], root)).toBe(EXIT_FAILED_INPUT);
    expect(output.errors).toStrictEqual([
      `tsconfig.base.json not found or not valid in ${root}: the vocabulary check reads its compilerOptions`,
    ]);
    expect(output.logs).toStrictEqual([]);
  });

  it('[V-40] tools:test builds core before they run (valid)', () => {
    const read = parseJsonSync(readFileSync(PROJECT_FILE, 'utf8'), 'project.json');
    expect(read.kind).toBe('ok');
    const project: Readonly<Record<string, unknown>> =
      read.kind === 'ok' && isRecord(read.value) ? read.value : {};
    const targets: Readonly<Record<string, unknown>> = isRecord(project['targets'])
      ? project['targets']
      : {};
    const groups = Object.keys(targets).filter((name) => name.startsWith('test-'));
    expect(groups.length).toBeGreaterThan(0);
    for (const name of [...groups, 'vocabulary']) {
      expect(targets[name]).toHaveProperty('dependsOn', expect.arrayContaining(CORE_BUILD));
    }
  });
});
