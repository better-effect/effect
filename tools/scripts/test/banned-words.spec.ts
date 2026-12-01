/*
Feature: Banned words in our API, docs and agent guide (DL-51, G3 CC-08, lint plan §3.4 row 2)
  Some words must not appear in what we publish. The first one is "adapter": we say airlock
  (inbound or outbound) or recipe instead. The check reads the exported names of packages/<name>/src,
  the string texts of the lint mapping (packages/lint/src/mapping/**, they are agent-facing docs),
  packages/<name>/README.md, docs/migration/**, docs/agent-guide/** and docs/rules/** when present.
  Matching ignores case. Each finding has id "be/banned-word", file:line, the word and the fix text.

  Scenario: [BW-01] the word in an exported name is a finding (DL-51)
    Given packages/demo/src/index.ts exports a function named "makeHttpAdapter"
    When the check runs
    Then it exits 1 and prints "packages/demo/src/index.ts:<line>: be/banned-word" with the word "adapter"
    And the line says "say airlock (inbound or outbound) or recipe"

  Scenario: [BW-02] the word in doc prose is a finding (DL-51)
    Given docs/migration/guide.md line 3 says "Use the Node adapter to run it"
    When the check runs
    Then it exits 1 and reports "docs/migration/guide.md:3"

  Scenario: [BW-03] the word in a package README is a finding (DL-51)
    Given packages/demo/README.md mentions "adapters"
    When the check runs
    Then it reports that README with its line number

  Scenario: [BW-04] the word in the agent guide is a finding (DL-51)
    Given docs/agent-guide/llms.txt mentions "Adapter"
    When the check runs
    Then it reports that file

  Scenario: [BW-05] the word in a lint mapping text is a finding (DL-51, mapping texts are agent-facing)
    Given a string in packages/lint/src/mapping/fates.ts says "use `@better-effect/adapter-node`"
    When the check runs
    Then it reports that file and the line of the string

  Scenario: [BW-06] matching ignores case (DL-51)
    Given doc lines with "ADAPTER", "Adapter" and "adapter"
    When the check runs
    Then each of the three lines is a finding

  Scenario: [BW-07] the phrase "ports and adapters" is allowed (G8 EA-10)
    Given docs/migration/guide.md says "the design follows Ports and Adapters"
    When the check runs
    Then it exits 0 with no finding

  Scenario: [BW-08] a third-party package name is allowed (exception)
    Given a doc line says "install `@aws-sdk/lib-adapter-utils`" and a code line imports from "axios-fetch-adapter"
    When the check runs
    Then neither line is a finding
    But "@better-effect/adapter-node" on the same kind of line is a finding, because it is our own name

  Scenario: [BW-09] users' code in fixture folders is ignored (exception)
    Given packages/demo/src/fixtures/user.ts exports "httpAdapter" and docs/migration/__fixtures__/a.md says "adapter"
    When the check runs
    Then it exits 0

  Scenario: [BW-10] internal names and comments in package sources are not API (valid)
    Given packages/demo/src/index.ts has a non-exported function "adapterHelper" and a comment "adapter"
    When the check runs
    Then it exits 0

  Scenario: [BW-11] a clean tree passes (valid)
    Given packages, docs and READMEs without banned words
    When the check runs
    Then it exits 0 and prints "banned words: 0 findings"

  Scenario: [BW-12] the word list is one named constant with per-word exceptions
    Then BANNED_WORDS has an entry for "adapter" with the fix text "say airlock (inbound or outbound) or recipe"
    And the allowed phrase "ports and adapters"

  Scenario: [BW-18] pages generated from the Drive bundles are not scanned (edge)
    Given docs/migration/exports/effect/Chat.md says "ChatAdapter" and docs/migration/guide.md says the same
    When the check runs
    Then only docs/migration/guide.md is reported

  Scenario: [BW-13] an allow-list entry with an expiry date hides a known hit until it expires (exceptional)
    Given tools/scripts/banned-words-allow.json lists the file, the matching text, a reason and expires "2099-01-01"
    When the check runs
    Then that hit is not a finding
    But with expires "2000-01-01" the hit is a finding again and says "allow-list entry expired 2000-01-01"

  Scenario: [BW-14] a broken allow-list is an environment error (exceptional)
    Given tools/scripts/banned-words-allow.json is not valid JSON, or an entry has no expiry date
    When the check runs
    Then it exits 2 and prints "invalid banned-words allow-list"

  Scenario: [BW-15] an unknown option is a usage error (invalid)
    When the check runs with "--bogus"
    Then it exits 2 and prints "unknown option"

  Scenario: [BW-16] JSON output for agents
    When the check runs with "--json"
    Then stdout is one JSON array of { id, file, line, word, fix }

  Scenario: [BW-17] the repository itself passes and the check is an Nx target
    Then tools/project.json has a target "banned-words" that runs the check
    And the check run on this repository exits 0

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { ALLOW_LIST_FILE, BANNED_WORDS, main, scan } from '../banned-words.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

const FIX = 'say airlock (inbound or outbound) or recipe';
const TODAY = '2026-11-30';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const tempDirs: string[] = [];
let logged: string[] = [];

function workspace(files: Readonly<Record<string, string>>): string {
  const tmp = mkdtempSync(path.join(tmpdir(), 'banned-'));
  tempDirs.push(tmp);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(tmp, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return tmp;
}

async function run(root: string, args: readonly string[] = []): Promise<Output> {
  logged = [];
  const code = await main(args, root, TODAY);
  return { code, text: logged.join('\n') };
}

function field(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  return Object.entries(value).find(([name]) => name === key)?.[1];
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('banned-words', () => {
  it('[BW-01] the word in an exported name is a finding (DL-51)', async () => {
    const root = workspace({
      'packages/demo/src/index.ts': [
        "import { x } from './x.js';",
        '',
        'export function makeHttpAdapter(): number {',
        '  return x;',
        '}',
        '',
      ].join('\n'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/index.ts:3: be/banned-word');
    expect(result.text).toContain('"adapter"');
    expect(result.text).toContain(FIX);
  });

  it('[BW-02] the word in doc prose is a finding (DL-51)', async () => {
    const root = workspace({
      'docs/migration/guide.md': '# Guide\n\nUse the Node adapter to run it\n',
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3: be/banned-word');
  });

  it('[BW-18] pages generated from the Drive bundles are not scanned (edge)', async () => {
    const root = workspace({
      'docs/migration/exports/effect/Chat.md': '# Chat\n\n`ChatAdapter` is an Effect export\n',
      'docs/migration/guide.md': '# Guide\n\nUse ChatAdapter here\n',
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3');
    expect(result.text).not.toContain('docs/migration/exports');
  });

  it('[BW-03] the word in a package README is a finding (DL-51)', async () => {
    const root = workspace({ 'packages/demo/README.md': '# demo\nWorks with adapters.\n' });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/README.md:2: be/banned-word');
  });

  it('[BW-04] the word in the agent guide is a finding (DL-51)', async () => {
    const root = workspace({ 'docs/agent-guide/llms.txt': 'An Adapter wraps the call.\n' });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/agent-guide/llms.txt:1: be/banned-word');
  });

  it('[BW-05] the word in a lint mapping text is a finding (DL-51, mapping texts are agent-facing)', async () => {
    const root = workspace({
      'packages/lint/src/mapping/fates.ts': [
        'const fates = {',
        '  main:',
        "    'use `@better-effect/adapter-node`',",
        '};',
        'export default fates;',
        '',
      ].join('\n'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/lint/src/mapping/fates.ts:3: be/banned-word');
  });

  it('[BW-06] matching ignores case (DL-51)', () => {
    const root = workspace({
      'docs/migration/case.md': 'one ADAPTER\ntwo Adapter\nthree adapter\n',
    });
    const findings = scan({ root, today: TODAY });
    expect(findings.map((finding) => finding.line)).toEqual([1, 2, 3]);
    expect(findings.every((finding) => finding.word === 'adapter')).toBe(true);
  });

  it('[BW-07] the phrase "ports and adapters" is allowed (G8 EA-10)', async () => {
    const root = workspace({
      'docs/migration/guide.md': 'the design follows Ports and Adapters\n',
    });
    const result = await run(root);
    expect(result.code).toBe(0);
    expect(scan({ root, today: TODAY })).toEqual([]);
  });

  it('[BW-08] a third-party package name is allowed (exception)', () => {
    const root = workspace({
      'docs/migration/third.md': [
        'install `@aws-sdk/lib-adapter-utils`',
        "import fetchAdapter from 'axios-fetch-adapter';",
        'install `@better-effect/adapter-node`',
        '',
      ].join('\n'),
    });
    const findings = scan({ root, today: TODAY });
    expect(findings.map((finding) => finding.line)).toEqual([3]);
  });

  it("[BW-09] users' code in fixture folders is ignored (exception)", async () => {
    const root = workspace({
      'packages/demo/src/fixtures/user.ts': 'export const httpAdapter = 1;\n',
      'docs/migration/__fixtures__/a.md': 'adapter\n',
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[BW-10] internal names and comments in package sources are not API (valid)', async () => {
    const root = workspace({
      'packages/demo/src/index.ts': [
        '// adapter',
        'function adapterHelper(): number {',
        '  return 1;',
        '}',
        'export const value = adapterHelper();',
        '',
      ].join('\n'),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[BW-11] a clean tree passes (valid)', async () => {
    const root = workspace({
      'packages/demo/src/index.ts': 'export const airlockRecipe = 1;\n',
      'packages/demo/README.md': '# demo\nAn inbound airlock.\n',
      'docs/migration/guide.md': 'Use a recipe.\n',
    });
    const result = await run(root);
    expect(result.code).toBe(0);
    expect(result.text).toContain('banned words: 0 findings');
  });

  it('[BW-12] the word list is one named constant with per-word exceptions', () => {
    const adapter = BANNED_WORDS.find((entry) => entry.word === 'adapter');
    expect(adapter?.fix).toBe(FIX);
    expect(adapter?.allowedPhrases).toContain('ports and adapters');
  });

  it('[BW-13] an allow-list entry with an expiry date hides a known hit until it expires (exceptional)', async () => {
    const files = (expires: string): Readonly<Record<string, string>> => ({
      'docs/migration/guide.md': 'see the old adapter-node page\n',
      [ALLOW_LIST_FILE]: JSON.stringify([
        {
          file: 'docs/migration/guide.md',
          text: 'old adapter-node page',
          reason: 'removed by T-1190',
          expires,
        },
      ]),
    });
    const kept = await run(workspace(files('2099-01-01')));
    expect(kept.code).toBe(0);
    const expired = await run(workspace(files('2000-01-01')));
    expect(expired.code).toBe(1);
    expect(expired.text).toContain('allow-list entry expired 2000-01-01');
  });

  it('[BW-14] a broken allow-list is an environment error (exceptional)', async () => {
    const notJson = await run(workspace({ [ALLOW_LIST_FILE]: '{ nope' }));
    expect(notJson.code).toBe(2);
    expect(notJson.text).toContain('invalid banned-words allow-list');
    const noExpiry = await run(
      workspace({
        [ALLOW_LIST_FILE]: JSON.stringify([{ file: 'a.md', text: 'adapter', reason: 'x' }]),
      }),
    );
    expect(noExpiry.code).toBe(2);
    expect(noExpiry.text).toContain('invalid banned-words allow-list');
  });

  it('[BW-15] an unknown option is a usage error (invalid)', async () => {
    const result = await run(workspace({}), ['--bogus']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown option');
  });

  it('[BW-16] JSON output for agents', async () => {
    const root = workspace({ 'docs/migration/guide.md': 'an adapter\n' });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(1);
    const parsed: unknown = JSON.parse(result.text);
    expect(Array.isArray(parsed)).toBe(true);
    const first: unknown = Array.isArray(parsed) ? parsed[0] : undefined;
    expect(field(first, 'id')).toBe('be/banned-word');
    expect(field(first, 'file')).toBe('docs/migration/guide.md');
    expect(field(first, 'line')).toBe(1);
    expect(field(first, 'word')).toBe('adapter');
    expect(field(first, 'fix')).toBe(FIX);
  });

  it('[BW-17] the repository itself passes and the check is an Nx target', async () => {
    const project: unknown = JSON.parse(
      readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8'),
    );
    const target = field(field(project, 'targets'), 'banned-words');
    expect(JSON.stringify(target)).toContain('tools/scripts/banned-words.ts');
    const result = await run(REPO_ROOT);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });
});
