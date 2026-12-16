import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import {
  AllowListError,
  BANNED_WORDS,
  main,
  parseAllowList,
  scan,
  todayUtc,
} from '../../../packages/tools/banned-words/src/index.ts';
import { parseJson } from '../airlocks/script-io.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';
import {
  ALLOW_LIST_FILE,
  BANNED_ARGS,
  BANNED_LOCATIONS,
  field,
  useBannedWorkspaces,
} from './support/banned-words-workspace.ts';
import { useConsoleCapture } from './support/console-capture.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

const FIX = 'say airlock (inbound or outbound) or recipe';
const TODAY = '2026-11-30';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_MAIN = path.join(REPO_ROOT, 'packages/tools/banned-words/src/main.ts');
const PACKAGE_PROJECT = path.join(REPO_ROOT, 'packages/tools/banned-words/project.json');
const PACKAGE_RUN_COMMAND = ['node packages/tools/banned-words/src/main.ts', ...BANNED_ARGS].join(
  ' ',
);
const TOOLS_TARGET_COMMAND = 'nx run tools-banned-words:run';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const capture = useConsoleCapture();
const workspace = useBannedWorkspaces();

function run(root: string, args: readonly string[] = []): Output {
  capture.lines.splice(0);
  const code = main([...BANNED_ARGS, ...args], root, TODAY);
  return { code, text: capture.lines.join('\n') };
}

function thrownCode(root: string): unknown {
  capture.lines.splice(0);
  const outcome = settleSync(() => main(BANNED_ARGS, root, TODAY));
  return outcome.kind === 'defect' ? Reflect.get(Object(outcome.defect), 'code') : outcome.kind;
}

describe('banned-words', () => {
  it('[BW-spec-folder] the recipe specs folder is scanned and neighboring spec folders are skipped', () => {
    const found = valueOf(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({
          'docs/specs/api-sources/recipe-x.d.ts': 'export type Adapter = number;\n',
        }),
        today: TODAY,
      }),
    );
    expect(found.map((finding) => [finding.file, finding.line, finding.word])).toStrictEqual([
      ['docs/specs/api-sources/recipe-x.d.ts', 1, 'adapter'],
    ]);
    const other = valueOf(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({ 'docs/specs/other/recipe-x.d.ts': 'export type Adapter = number;\n' }),
        today: TODAY,
      }),
    );
    expect(other).toStrictEqual([]);
    const clean = valueOf(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({
          'docs/specs/api-sources/recipe-x.d.ts': 'export type Recipe = number;\n',
        }),
        today: TODAY,
      }),
    );
    expect(clean).toStrictEqual([]);
  });

  it('[BW-01] the word in an exported name is a finding (DL-51)', () => {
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
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/src/index.ts:3: be/banned-word');
    expect(result.text).toContain('"adapter"');
    expect(result.text).toContain(FIX);
  });

  it('[BW-02] the word in doc prose is a finding (DL-51)', () => {
    const root = workspace({
      'docs/migration/guide.md': '# Guide\n\nUse the Node adapter to run it\n',
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3: be/banned-word');
  });

  it('[BW-18] pages generated from the Drive bundles are not scanned (edge)', () => {
    const root = workspace({
      'docs/migration/exports/effect/Chat.md': '# Chat\n\n`ChatAdapter` is an Effect export\n',
      'docs/migration/guide.md': '# Guide\n\nUse ChatAdapter here\n',
    });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/migration/guide.md:3');
    expect(result.text).not.toContain('docs/migration/exports');
  });

  it('[BW-03] the word in a package README is a finding (DL-51)', () => {
    const root = workspace({ 'packages/demo/README.md': '# demo\nWorks with adapters.\n' });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/demo/README.md:2: be/banned-word');
  });

  it('[BW-04] the word in the agent guide is a finding (DL-51)', () => {
    const root = workspace({ 'docs/agent-guide/llms.txt': 'An Adapter wraps the call.\n' });
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('docs/agent-guide/llms.txt:1: be/banned-word');
  });

  it('[BW-05] the word in a lint mapping text is a finding (DL-51, mapping texts are agent-facing)', () => {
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
    const result = run(root);
    expect(result.code).toBe(1);
    expect(result.text).toContain('packages/lint/src/mapping/fates.ts:3: be/banned-word');
  });

  it('[BW-06] matching ignores case (DL-51)', () => {
    const root = workspace({
      'docs/migration/case.md': 'one ADAPTER\ntwo Adapter\nthree adapter\n',
    });
    const findings = valueOf(scan({ ...BANNED_LOCATIONS, root, today: TODAY }));
    expect(findings.map((finding) => finding.line)).toStrictEqual([1, 2, 3]);
    expect(findings.every((finding) => finding.word === 'adapter')).toBe(true);
  });

  it('[BW-07] the phrase "ports and adapters" is allowed (G8 EA-10)', () => {
    const root = workspace({
      'docs/migration/guide.md': 'the design follows Ports and Adapters\n',
    });
    const result = run(root);
    expect(result.code).toBe(0);
    expect(valueOf(scan({ ...BANNED_LOCATIONS, root, today: TODAY }))).toStrictEqual([]);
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
    const findings = valueOf(scan({ ...BANNED_LOCATIONS, root, today: TODAY }));
    expect(findings.map((finding) => finding.line)).toStrictEqual([3]);
  });

  it("[BW-09] users' code in fixture folders is ignored (exception)", () => {
    const root = workspace({
      'packages/demo/src/fixtures/user.ts': 'export const httpAdapter = 1;\n',
      'docs/migration/__fixtures__/a.md': 'adapter\n',
    });
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[BW-10] internal names and comments in package sources are not API (valid)', () => {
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
    const result = run(root);
    expect(result.code).toBe(0);
  });

  it('[BW-11] a clean tree passes (valid)', () => {
    const root = workspace({
      'packages/demo/src/index.ts': 'export const airlockRecipe = 1;\n',
      'packages/demo/README.md': '# demo\nAn inbound airlock.\n',
      'docs/migration/guide.md': 'Use a recipe.\n',
    });
    const result = run(root);
    expect(result.code).toBe(0);
    expect(result.text).toContain('banned words: 0 findings');
  });

  it('[BW-12] [regression] the word list is one named constant with per-word exceptions', () => {
    const adapter = BANNED_WORDS.find((entry) => entry.word === 'adapter');
    expect(adapter?.fix).toBe(FIX);
    expect(adapter?.allowedPhrases).toContain('ports and adapters');
  });

  it('[BW-13] an allow-list entry with an expiry date hides a known hit until it expires (exceptional)', () => {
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
    const kept = run(workspace(files('2099-01-01')));
    expect(kept.code).toBe(0);
    const expired = run(workspace(files('2000-01-01')));
    expect(expired.code).toBe(1);
    expect(expired.text).toContain('allow-list entry expired 2000-01-01');
  });

  it('[BW-14] a broken allow-list is an environment error (exceptional)', () => {
    const notJson = run(workspace({ [ALLOW_LIST_FILE]: '{ nope' }));
    expect(notJson.code).toBe(2);
    expect(notJson.text).toContain('invalid banned-words allow-list');
    const noExpiry = run(
      workspace({
        [ALLOW_LIST_FILE]: JSON.stringify([{ file: 'a.md', text: 'adapter', reason: 'x' }]),
      }),
    );
    expect(noExpiry.code).toBe(2);
    expect(noExpiry.text).toContain('invalid banned-words allow-list');
  });

  it('[BW-15] an unknown option is a usage error (invalid)', () => {
    const result = run(workspace({}), ['--bogus']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown option');
  });

  it('[BW-16] JSON output for agents', () => {
    const root = workspace({ 'docs/migration/guide.md': 'an adapter\n' });
    const result = run(root, ['--json']);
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
    const project = valueOf(
      await parseJson(readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8'), 'tools'),
    );
    const target = field(field(project, 'targets'), 'banned-words');
    expect(field(field(target, 'options'), 'command')).toContain(TOOLS_TARGET_COMMAND);
    const packageProject = valueOf(
      await parseJson(readFileSync(PACKAGE_PROJECT, 'utf8'), 'banned-words'),
    );
    const packageTarget = field(field(packageProject, 'targets'), 'run');
    expect(field(field(packageTarget, 'options'), 'command')).toBe(PACKAGE_RUN_COMMAND);
    const result = run(REPO_ROOT);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });

  it('[BW-19] a broken allow-list is a failure value named AllowListError (exceptional)', () => {
    const notJson = scan({
      ...BANNED_LOCATIONS,
      root: workspace({ [ALLOW_LIST_FILE]: '{ nope' }),
      today: TODAY,
    });
    expect(notJson.kind).toBe('failure');
    expect(messageOf(notJson)).toBe('invalid banned-words allow-list: not valid JSON');
    const notArray = scan({
      ...BANNED_LOCATIONS,
      root: workspace({ [ALLOW_LIST_FILE]: '{}' }),
      today: TODAY,
    });
    expect(messageOf(notArray)).toBe('invalid banned-words allow-list: expected an array');
    const incomplete = scan({
      ...BANNED_LOCATIONS,
      root: workspace({
        [ALLOW_LIST_FILE]: JSON.stringify([{ file: 'a.md', text: 'adapter', reason: 'x' }]),
      }),
      today: TODAY,
    });
    expect(messageOf(incomplete)).toBe(
      'invalid banned-words allow-list: entry 0 needs file, text, reason and expires (YYYY-MM-DD)',
    );
    const failures = [notJson, notArray, incomplete];
    expect(
      failures.every(
        (result) => result.kind === 'failure' && result.error instanceof AllowListError,
      ),
    ).toBe(true);
    expect(
      failures.map((result) => (result.kind === 'failure' ? result.error.name : '')),
    ).toStrictEqual(['AllowListError', 'AllowListError', 'AllowListError']);
    expect(parseAllowList('[1]').kind).toBe('failure');
    expect(parseAllowList('[]')).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[BW-20] a folder where a package README should be is a defect, not a finding (exceptional)', () => {
    const root = workspace({ 'packages/demo/README.md/keep.txt': 'x\n' });
    expect(thrownCode(root)).toBe('EISDIR');
    expect(capture.lines).toStrictEqual([]);
  });

  it('[BW-21] a folder at the allow-list path is a defect (exceptional)', () => {
    const root = workspace({ [`${ALLOW_LIST_FILE}/keep.txt`]: 'x\n' });
    expect(thrownCode(root)).toBe('EISDIR');
    expect(capture.lines).toStrictEqual([]);
  });

  it('[BW-22] a file where the packages folder should be is a defect (exceptional)', () => {
    const root = workspace({ packages: 'not a folder\n' });
    expect(thrownCode(root)).toBe('ENOTDIR');
    expect(capture.lines).toStrictEqual([]);
  });

  it('[BW-23] the packaged entry exits 1 with an empty stdout on a read failure (exceptional)', () => {
    const root = workspace({ 'packages/demo/README.md/keep.txt': 'x\n' });
    const result = spawnSync(process.execPath, [PACKAGE_MAIN, ...BANNED_ARGS], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('EISDIR');
  });

  it('[BW-24] today is the UTC date as YYYY-MM-DD (valid)', () => {
    expect(todayUtc()).toMatch(DATE_PATTERN);
  });
});
