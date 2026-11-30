/*
Feature: onExit is only the exit mode option of scope (DL-55, PC-119, lint plan §3.4 row 3)
  The name onExit means one thing in our API: the exit mode option of scope(fn, { onExit }).
  The callback of the process-main recipe is onShutdown. The banned-words check therefore accepts
  onExit in two code places only: a property of the interface or type named ScopeOptions, and a
  property of the object literal that is the second argument of a call to scope. Everywhere else
  in the scanned files it is a finding with the id "be/banned-word", the word "onExit" and a fix
  text that says "use onShutdown". In prose (README, docs/migration, docs/agent-guide, docs/rules,
  and the texts of the lint mapping) it is accepted only inside a code span or fenced block that
  calls scope(. The scanned files are the ones of the banned-words check; fixtures stay ignored.

  Scenario: [OE-01] ScopeOptions may declare onExit (valid, DL-55)
    Given packages/demo/src/index.ts exports an interface ScopeOptions with a property onExit
    And a type alias ScopeOptions whose literal has a property onExit in another file
    When the check runs
    Then it exits 0

  Scenario: [OE-02] a scope call may pass onExit in its options (valid, DL-55)
    Given a package source calls scope(fn, { onExit: 'join' })
    When the check runs
    Then it exits 0

  Scenario: [OE-03] an exported options interface with onExit is a finding (invalid, PC-119)
    Given packages/demo/src/main.ts exports an interface RunMainOptions with a property onExit
    When the check runs
    Then it exits 1 and prints "packages/demo/src/main.ts:<line>: be/banned-word" with the word "onExit"
    And the fix text says "use onShutdown"

  Scenario: [OE-04] passing onExit to another call is a finding (invalid, PC-119)
    Given a package source calls runMain(main, { onExit })
    And another call passes { onExit: 1 } as the second argument of wire
    When the check runs
    Then both lines are findings

  Scenario: [OE-05] onExit as the first argument of scope is a finding (invalid)
    Given a package source calls scope({ onExit: 'join' }, fn)
    When the check runs
    Then it is a finding, because only the second argument is the options

  Scenario: [OE-06] an exported name or a local name onExit is a finding (invalid)
    Given a package source exports a function named onExit
    And another source has a non-exported function with a parameter named onExit
    When the check runs
    Then each declaration is a finding

  Scenario: [OE-07] reading options.onExit is not a finding (exceptional)
    Given a package source reads the member with the expression options.onExit
    When the check runs
    Then it exits 0, because the name is declared, and checked, where the options type lives

  Scenario: [OE-08] doc prose with onExit is a finding (invalid)
    Given docs/migration/guide.md line 3 says "The onExit callback runs last"
    When the check runs
    Then it exits 1 and reports "docs/migration/guide.md:3" with the word "onExit"

  Scenario: [OE-09] a README with onExit is a finding (invalid)
    Given packages/demo/README.md line 2 says "Pass onExit to the runner"
    When the check runs
    Then it reports that README with line 2

  Scenario: [OE-10] a code span that calls scope( may mention onExit (valid)
    Given a doc line says "Use `scope(fn, { onExit: 'join' })` to wait for children"
    When the check runs
    Then it exits 0

  Scenario: [OE-11] a code span that does not call scope( is a finding (invalid)
    Given a doc line says "Write `runMain(main, { onExit })` for a hook"
    When the check runs
    Then that line is a finding

  Scenario: [OE-12] the onExit of a prose sentence next to a scope span is still a finding (exceptional)
    Given a doc line says "onExit is the exit mode, see `scope(fn)`"
    When the check runs
    Then that line is a finding, because the word is outside the code span

  Scenario: [OE-13] a fenced block that calls scope( may mention onExit (valid)
    Given a doc has a fenced block whose code calls scope(fn, { onExit: 'abort' }) over several lines
    When the check runs
    Then it exits 0

  Scenario: [OE-14] a fenced typescript block that passes onExit elsewhere is a finding (invalid)
    Given a doc has a fenced ts block with scope(fn, { onExit: 'join' }) and runMain(main, { onExit })
    When the check runs
    Then only the runMain line of the block is a finding, with its line number in the doc

  Scenario: [OE-15] lint mapping: the Effect member name is data, replacement prose is not (valid and invalid)
    Given packages/lint/src/mapping has an entry with member: 'onExit'
    And a replacement text that says "use `scope(fn, { onExit: 'abort' })`"
    When the check runs
    Then it exits 0
    But a replacement text that says "write the onExit hook" is a finding with its line

  Scenario: [OE-16] fixture and build folders are ignored (exception)
    Given packages/demo/src/fixtures/a.ts and docs/migration/__fixtures__/a.md use onExit freely
    When the check runs
    Then it exits 0

  Scenario: [OE-17] an allow-list entry hides a known onExit hit until it expires (exceptional)
    Given the allow-list names the file, the matching text, a reason and expires "2099-01-01"
    When the check runs
    Then the hit is not a finding
    But with expires "2000-01-01" it is a finding that says "allow-list entry expired 2000-01-01"

  Scenario: [OE-18] the word list has an onExit entry that points to onShutdown (valid)
    Then BANNED_WORDS has an entry for "onExit" whose fix text says "use onShutdown"
    And the existing entry for "adapter" is unchanged

  Scenario: [OE-19] a clean tree and the repository itself pass (valid)
    Given sources that use onExit only in the two accepted places
    When the check runs
    Then it prints "banned words: 0 findings"

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { ALLOW_LIST_FILE, BANNED_WORDS, main } from '../banned-words.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

const TODAY = '2026-11-30';
const FIX_HINT = 'use onShutdown';
const tempDirs: string[] = [];
let logged: string[] = [];

function workspace(files: Readonly<Record<string, string>>): string {
  const tmp = mkdtempSync(path.join(tmpdir(), 'banned-onexit-'));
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

function lines(...rows: readonly string[]): string {
  return `${rows.join('\n')}\n`;
}

function findingCount(text: string): number {
  return text.split('\n').filter((row) => row.includes('be/banned-word')).length;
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

describe('banned-words onExit', () => {
  it('[OE-01] ScopeOptions may declare onExit (valid, DL-55)', async () => {
    const root = workspace({
      'packages/demo/src/index.ts': lines(
        'export interface ScopeOptions {',
        "  readonly onExit?: 'abort' | 'join';",
        '}',
      ),
      'packages/demo/src/alias.ts': lines(
        'export type ScopeOptions = {',
        "  readonly onExit?: 'abort' | 'join';",
        '};',
      ),
    });
    const result = await run(root);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });

  it('[OE-02] a scope call may pass onExit in its options (valid, DL-55)', async () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines(
        "import { scope } from './scope.js';",
        "export const a = scope(async () => 1, { onExit: 'join' });",
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-03] an exported options interface with onExit is a finding (invalid, PC-119)', async () => {
    const root = workspace({
      'packages/demo/src/main.ts': lines(
        'export interface RunMainOptions {',
        '  readonly onExit?: () => void;',
        '}',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/main.ts:2: be/banned-word');
    expect(result.text).toContain('"onExit"');
    expect(result.text).toContain(FIX_HINT);
  });

  it('[OE-04] passing onExit to another call is a finding (invalid, PC-119)', async () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines(
        'const onExit = (): void => undefined;',
        'runMain(main, { onExit });',
        'wire(deps, { onExit: 1 });',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/use.ts:2: be/banned-word');
    expect(result.text).toContain('packages/demo/src/use.ts:3: be/banned-word');
  });

  it('[OE-05] onExit as the first argument of scope is a finding (invalid)', async () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines("scope({ onExit: 'join' }, fn);"),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/use.ts:1: be/banned-word');
  });

  it('[OE-06] an exported name or a local name onExit is a finding (invalid)', async () => {
    const root = workspace({
      'packages/demo/src/a.ts': lines('export function onExit(): void {}'),
      'packages/demo/src/b.ts': lines(
        'function helper(onExit: () => void): void {',
        '  onExit();',
        '}',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/a.ts:1: be/banned-word');
    expect(result.text).toContain('packages/demo/src/b.ts:1: be/banned-word');
  });

  it('[OE-07] reading options.onExit is not a finding (exceptional)', async () => {
    const root = workspace({
      'packages/demo/src/impl.ts': lines(
        'export function mode(options: { readonly mode: string }): string {',
        '  return options.onExit;',
        '}',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-08] doc prose with onExit is a finding (invalid)', async () => {
    const root = workspace({
      'docs/migration/guide.md': lines('# Guide', '', 'The onExit callback runs last'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3: be/banned-word');
    expect(result.text).toContain('"onExit"');
    expect(result.text).toContain(FIX_HINT);
  });

  it('[OE-09] a README with onExit is a finding (invalid)', async () => {
    const root = workspace({
      'packages/demo/README.md': lines('# demo', 'Pass onExit to the runner'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/README.md:2: be/banned-word');
  });

  it('[OE-10] a code span that calls scope( may mention onExit (valid)', async () => {
    const root = workspace({
      'docs/rules/a.md': lines("Use `scope(fn, { onExit: 'join' })` to wait for children"),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-11] a code span that does not call scope( is a finding (invalid)', async () => {
    const root = workspace({
      'docs/rules/a.md': lines('Write `runMain(main, { onExit })` for a hook'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/rules/a.md:1: be/banned-word');
  });

  it('[OE-12] the onExit of a prose sentence next to a scope span is still a finding (exceptional)', async () => {
    const root = workspace({
      'docs/rules/a.md': lines('onExit is the exit mode, see `scope(fn)`'),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/rules/a.md:1: be/banned-word');
  });

  it('[OE-13] a fenced block that calls scope( may mention onExit (valid)', async () => {
    const root = workspace({
      'docs/agent-guide/a.md': lines(
        '# Scopes',
        '```',
        'const r = scope(',
        '  fn,',
        "  { onExit: 'abort' },",
        ');',
        '```',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-14] a fenced typescript block that passes onExit elsewhere is a finding (invalid)', async () => {
    const root = workspace({
      'docs/agent-guide/a.md': lines(
        '# Scopes',
        '```ts',
        "scope(fn, { onExit: 'join' });",
        'runMain(main, { onExit });',
        '```',
      ),
    });
    const result = await run(root);
    expect(result.code).toBe(1);
    expect(findingCount(result.text)).toBe(1);
    expect(result.text).toContain('docs/agent-guide/a.md:4: be/banned-word');
  });

  it('[OE-15] lint mapping: the Effect member name is data, replacement prose is not (valid and invalid)', async () => {
    const ok = workspace({
      'packages/lint/src/mapping/entries.ts': lines(
        'export const entries = [',
        '  {',
        "    member: 'onExit',",
        "    replacement: 'use `scope(fn, { onExit: \\'abort\\' })`',",
        '  },',
        '];',
      ),
    });
    expect((await run(ok)).code).toBe(0);
    const bad = workspace({
      'packages/lint/src/mapping/entries.ts': lines(
        'export const entries = [',
        '  {',
        "    member: 'onExit',",
        "    replacement: 'write the onExit hook',",
        '  },',
        '];',
      ),
    });
    const result = await run(bad);
    expect(result.code).toBe(1);
    expect(findingCount(result.text)).toBe(1);
    expect(result.text).toContain('packages/lint/src/mapping/entries.ts:4: be/banned-word');
  });

  it('[OE-16] fixture and build folders are ignored (exception)', async () => {
    const root = workspace({
      'packages/demo/src/fixtures/a.ts': lines('export const onExit = 1;'),
      'docs/migration/__fixtures__/a.md': lines('The onExit callback'),
    });
    const result = await run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-17] an allow-list entry hides a known onExit hit until it expires (exceptional)', async () => {
    const files = {
      'docs/migration/guide.md': lines('The onExit callback runs last'),
    };
    const entry = (expires: string): string =>
      JSON.stringify([
        { file: 'docs/migration/guide.md', text: 'onExit callback', reason: 'quote', expires },
      ]);
    const live = await run(workspace({ ...files, [ALLOW_LIST_FILE]: entry('2099-01-01') }));
    expect(live.code).toBe(0);
    const expired = await run(workspace({ ...files, [ALLOW_LIST_FILE]: entry('2000-01-01') }));
    expect(expired.code).toBe(1);
    expect(expired.text).toContain('allow-list entry expired 2000-01-01');
  });

  it('[OE-18] the word list has an onExit entry that points to onShutdown (valid)', () => {
    const entry = BANNED_WORDS.find((candidate) => candidate.word === 'onExit');
    expect(entry?.fix).toContain(FIX_HINT);
    const adapter = BANNED_WORDS.find((candidate) => candidate.word === 'adapter');
    expect(adapter?.fix).toBe('say airlock (inbound or outbound) or recipe');
    expect(adapter?.allowedPhrases).toEqual(['ports and adapters']);
  });

  it('[OE-19] a clean tree and the repository itself pass (valid)', async () => {
    const root = workspace({
      'packages/demo/src/index.ts': lines(
        'export interface ScopeOptions {',
        "  readonly onExit?: 'abort' | 'join';",
        '}',
        "export const a = scope(async () => 1, { onExit: 'abort' });",
      ),
      'docs/migration/guide.md': lines("Use `scope(fn, { onExit: 'abort' })`."),
    });
    const result = await run(root);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });
});
