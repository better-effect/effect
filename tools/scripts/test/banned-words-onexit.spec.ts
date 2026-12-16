import { describe, expect, it } from '@rstest/core';
import { BANNED_WORDS, main } from '../../../packages/tools/banned-words/src/index.ts';
import {
  ALLOW_LIST_FILE,
  BANNED_ARGS,
  useBannedWorkspaces,
} from './support/banned-words-workspace.ts';
import { useConsoleCapture } from './support/console-capture.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

const TODAY = '2026-11-30';
const FIX_HINT = 'use onShutdown';
const capture = useConsoleCapture();
const workspace = useBannedWorkspaces();

function run(root: string, args: readonly string[] = []): Output {
  capture.lines.splice(0);
  const code = main([...BANNED_ARGS, ...args], root, TODAY);
  return { code, text: capture.lines.join('\n') };
}

function lines(...rows: readonly string[]): string {
  return `${rows.join('\n')}\n`;
}

function findingCount(text: string): number {
  return text.split('\n').filter((row) => row.includes('be/banned-word')).length;
}

describe('banned-words onExit', () => {
  it('[OE-01] ScopeOptions may declare onExit (valid, DL-55)', () => {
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
    const result = run(root);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });

  it('[OE-02] a scope call may pass onExit in its options (valid, DL-55)', () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines(
        "import { scope } from './scope.js';",
        "export const a = scope(() => 1, { onExit: 'join' });",
      ),
    });
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-03] an exported options interface with onExit is a finding (invalid, PC-119)', () => {
    const root = workspace({
      'packages/demo/src/main.ts': lines(
        'export interface RunMainOptions {',
        '  readonly onExit?: () => void;',
        '}',
      ),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/main.ts:2: be/banned-word');
    expect(result.text).toContain('"onExit"');
    expect(result.text).toContain(FIX_HINT);
  });

  it('[OE-04] passing onExit to another call is a finding (invalid, PC-119)', () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines(
        'const onExit = (): void => undefined;',
        'runMain(main, { onExit });',
        'wire(deps, { onExit: 1 });',
      ),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/use.ts:2: be/banned-word');
    expect(result.text).toContain('packages/demo/src/use.ts:3: be/banned-word');
  });

  it('[OE-05] onExit as the first argument of scope is a finding (invalid)', () => {
    const root = workspace({
      'packages/demo/src/use.ts': lines("scope({ onExit: 'join' }, fn);"),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/use.ts:1: be/banned-word');
  });

  it('[OE-06] an exported name or a local name onExit is a finding (invalid)', () => {
    const root = workspace({
      'packages/demo/src/a.ts': lines('export function onExit(): void {}'),
      'packages/demo/src/b.ts': lines(
        'function helper(onExit: () => void): void {',
        '  onExit();',
        '}',
      ),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/a.ts:1: be/banned-word');
    expect(result.text).toContain('packages/demo/src/b.ts:1: be/banned-word');
  });

  it('[OE-07] reading options.onExit is not a finding (exceptional)', () => {
    const root = workspace({
      'packages/demo/src/impl.ts': lines(
        'export function mode(options: { readonly mode: string }): string {',
        '  return options.onExit;',
        '}',
      ),
    });
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-08] doc prose with onExit is a finding (invalid)', () => {
    const root = workspace({
      'docs/migration/guide.md': lines('# Guide', '', 'The onExit callback runs last'),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3: be/banned-word');
    expect(result.text).toContain('"onExit"');
    expect(result.text).toContain(FIX_HINT);
  });

  it('[OE-09] a README with onExit is a finding (invalid)', () => {
    const root = workspace({
      'packages/demo/README.md': lines('# demo', 'Pass onExit to the runner'),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/README.md:2: be/banned-word');
  });

  it('[OE-10] a code span that calls scope( may mention onExit (valid)', () => {
    const root = workspace({
      'docs/rules/a.md': lines("Use `scope(fn, { onExit: 'join' })` to wait for children"),
    });
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-11] a code span that does not call scope( is a finding (invalid)', () => {
    const root = workspace({
      'docs/rules/a.md': lines('Write `runMain(main, { onExit })` for a hook'),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/rules/a.md:1: be/banned-word');
  });

  it('[OE-12] the onExit of a prose sentence next to a scope span is still a finding (exceptional)', () => {
    const root = workspace({
      'docs/rules/a.md': lines('onExit is the exit mode, see `scope(fn)`'),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/rules/a.md:1: be/banned-word');
  });

  it('[OE-13] a fenced block that calls scope( may mention onExit (valid)', () => {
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
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-14] a fenced typescript block that passes onExit elsewhere is a finding (invalid)', () => {
    const root = workspace({
      'docs/agent-guide/a.md': lines(
        '# Scopes',
        '```ts',
        "scope(fn, { onExit: 'join' });",
        'runMain(main, { onExit });',
        '```',
      ),
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(findingCount(result.text)).toBe(1);
    expect(result.text).toContain('docs/agent-guide/a.md:4: be/banned-word');
  });

  it('[OE-15] lint mapping: the Effect member name is data, replacement prose is not (valid and invalid)', () => {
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
    expect(run(ok).code).toBe(0);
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
    const result = run(bad);
    expect(result.code).toBe(1);
    expect(findingCount(result.text)).toBe(1);
    expect(result.text).toContain('packages/lint/src/mapping/entries.ts:4: be/banned-word');
  });

  it('[OE-16] fixture and build folders are ignored (exception)', () => {
    const root = workspace({
      'packages/demo/src/fixtures/a.ts': lines('export const onExit = 1;'),
      'docs/migration/__fixtures__/a.md': lines('The onExit callback'),
    });
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[OE-17] an allow-list entry hides a known onExit hit until it expires (exceptional)', () => {
    const files = {
      'docs/migration/guide.md': lines('The onExit callback runs last'),
    };
    const entry = (expires: string): string =>
      JSON.stringify([
        { file: 'docs/migration/guide.md', text: 'onExit callback', reason: 'quote', expires },
      ]);
    const live = run(workspace({ ...files, [ALLOW_LIST_FILE]: entry('2099-01-01') }));
    expect(live.code).toBe(0);
    const expired = run(workspace({ ...files, [ALLOW_LIST_FILE]: entry('2000-01-01') }));
    expect(expired.code).toBe(1);
    expect(expired.text).toContain('allow-list entry expired 2000-01-01');
  });

  it('[OE-18] [regression] the word list has an onExit entry that points to onShutdown (valid)', () => {
    const entry = BANNED_WORDS.find((candidate) => candidate.word === 'onExit');
    expect(entry?.fix).toContain(FIX_HINT);
    const adapter = BANNED_WORDS.find((candidate) => candidate.word === 'adapter');
    expect(adapter?.fix).toBe('say airlock (inbound or outbound) or recipe');
    expect(adapter?.allowedPhrases).toStrictEqual(['ports and adapters']);
  });

  it('[OE-19] a clean tree and the repository itself pass (valid)', () => {
    const root = workspace({
      'packages/demo/src/index.ts': lines(
        'export interface ScopeOptions {',
        "  readonly onExit?: 'abort' | 'join';",
        '}',
        "export const a = scope(() => 1, { onExit: 'abort' });",
      ),
      'docs/migration/guide.md': lines("Use `scope(fn, { onExit: 'abort' })`."),
    });
    const result = run(root);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });
});
