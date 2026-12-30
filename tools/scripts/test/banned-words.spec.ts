import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { run as runOp } from '@better-effect/core';
import { isString, propertyOf } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import {
  BANNED_WORDS,
  EXIT_CODES,
  checkBannedWords,
  scan,
} from '../../../packages/tools/banned-words/src/index.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import {
  BANNED_ARGS,
  BANNED_LOCATIONS,
  field,
  useBannedWorkspaces,
} from './support/banned-words-workspace.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import { runToolMain } from '@better-effect/tools-test-support/tool-run';

interface Output {
  readonly code: number | undefined;
  readonly printed: string;
  readonly text: string;
}

const FIX = 'say airlock (inbound or outbound) or recipe';
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_MAIN = path.join(REPO_ROOT, 'packages/tools/banned-words/src/main.ts');
const PACKAGE_PROJECT = path.join(REPO_ROOT, 'packages/tools/banned-words/project.json');
const PACKAGE_RUN_COMMAND = ['node packages/tools/banned-words/src/main.ts', ...BANNED_ARGS].join(
  ' ',
);
const TOOLS_TARGET_COMMAND = 'nx run tools-banned-words:run';
const capture = useConsoleCapture();
const workspace = useBannedWorkspaces();

async function ended(root: string, args: readonly string[]): Promise<Output> {
  capture.lines.splice(0);
  const { code, failure } = await runToolMain(checkBannedWords, EXIT_CODES, args, root);
  const printed = capture.lines.join('\n');
  return { code, printed, text: [printed, failure].join('\n') };
}

async function run(root: string, args: readonly string[] = []): Promise<Output> {
  return await ended(root, [...BANNED_ARGS, ...args]);
}

async function thrownCode(root: string): Promise<unknown> {
  capture.lines.splice(0);
  const outcome = await runOp(checkBannedWords, { args: BANNED_ARGS, cwd: root });
  return outcome.kind === 'defect' ? propertyOf(outcome.defect, 'code', isString) : outcome.kind;
}

describe('banned-words', () => {
  it('[BW-spec-folder] the recipe specs folder is scanned and neighboring spec folders are skipped', () => {
    const found = assertOk(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({
          'docs/specs/api-sources/recipe-x.d.ts': 'export type Adapter = number;\n',
        }),
      }),
    );
    expect(found.map((finding) => [finding.file, finding.line, finding.word])).toStrictEqual([
      ['docs/specs/api-sources/recipe-x.d.ts', 1, 'adapter'],
    ]);
    const other = assertOk(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({ 'docs/specs/other/recipe-x.d.ts': 'export type Adapter = number;\n' }),
      }),
    );
    expect(other).toStrictEqual([]);
    const clean = assertOk(
      scan({
        ...BANNED_LOCATIONS,
        root: workspace({
          'docs/specs/api-sources/recipe-x.d.ts': 'export type Recipe = number;\n',
        }),
      }),
    );
    expect(clean).toStrictEqual([]);
  });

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
    const findings = assertOk(scan({ ...BANNED_LOCATIONS, root }));
    expect(findings.map((finding) => finding.line)).toStrictEqual([1, 2, 3]);
    expect(findings.every((finding) => finding.word === 'adapter')).toBe(true);
  });

  it('[BW-07] the phrase "ports and adapters" is allowed (G8 EA-10)', async () => {
    const root = workspace({
      'docs/migration/guide.md': 'the design follows Ports and Adapters\n',
    });
    const result = await run(root);
    expect(result.code).toBe(0);
    expect(assertOk(scan({ ...BANNED_LOCATIONS, root }))).toStrictEqual([]);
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
    const findings = assertOk(scan({ ...BANNED_LOCATIONS, root }));
    expect(findings.map((finding) => finding.line)).toStrictEqual([3]);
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

  it('[BW-12] [regression] the word list is one named constant with per-word exceptions', () => {
    const adapter = BANNED_WORDS.find((entry) => entry.word === 'adapter');
    expect(adapter?.fix).toBe(FIX);
    expect(adapter?.allowedPhrases).toContain('ports and adapters');
  });

  it('[BW-15] an unknown option is a usage error (invalid)', async () => {
    const result = await run(workspace({}), ['--bogus']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('Unknown option');
  });

  it('[BW-16] JSON output for agents', async () => {
    const root = workspace({ 'docs/migration/guide.md': 'an adapter\n' });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(1);
    const parsed: unknown = JSON.parse(result.printed);
    expect(Array.isArray(parsed)).toBe(true);
    const first: unknown = Array.isArray(parsed) ? parsed[0] : undefined;
    expect(field(first, 'id')).toBe('be/banned-word');
    expect(field(first, 'file')).toBe('docs/migration/guide.md');
    expect(field(first, 'line')).toBe(1);
    expect(field(first, 'word')).toBe('adapter');
    expect(field(first, 'fix')).toBe(FIX);
  });

  it('[BW-17] the repository itself passes and the check is an Nx target', async () => {
    const project = assertOk(
      await parseJson(readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8'), 'tools'),
    );
    const target = field(field(project, 'targets'), 'banned-words');
    expect(field(field(target, 'options'), 'command')).toContain(TOOLS_TARGET_COMMAND);
    const packageProject = assertOk(
      await parseJson(readFileSync(PACKAGE_PROJECT, 'utf8'), 'banned-words'),
    );
    const packageTarget = field(field(packageProject, 'targets'), 'run');
    expect(field(field(packageTarget, 'options'), 'command')).toBe(PACKAGE_RUN_COMMAND);
    const result = await run(REPO_ROOT);
    expect(result.text).toContain('banned words: 0 findings');
    expect(result.code).toBe(0);
  });

  it('[BW-20] a folder where a package README should be is a defect, not a finding (exceptional)', async () => {
    const root = workspace({ 'packages/demo/README.md/keep.txt': 'x\n' });
    expect(await thrownCode(root)).toBe('EISDIR');
    expect(capture.lines).toStrictEqual([]);
  });

  it('[BW-22] a file where the packages folder should be is a defect (exceptional)', async () => {
    const root = workspace({ packages: 'not a folder\n' });
    expect(await thrownCode(root)).toBe('ENOTDIR');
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

  it('[BW-24] an empty value and a plain path are usage errors', async () => {
    const root = workspace({});
    for (const option of ['--mapping', '--docs']) {
      const empty = await run(root, [option, '']);
      expect(empty.code).toBe(2);
      expect(empty.text).toContain(`BannedWordsUsageError: missing value for ${option}`);
    }
    const plain = await run(root, ['docs/migration']);
    expect(plain.code).toBe(2);
    expect(plain.text).toContain('BannedWordsUsageError: ');
    expect(plain.text).toContain("'docs/migration'");
  });

  it('[BW-25] the packaged entry exits with 2 on an unknown option and with 1 on a finding', () => {
    const root = workspace({ 'docs/migration/guide.md': 'an adapter\n' });
    const entry = (args: readonly string[]) =>
      spawnSync(process.execPath, [PACKAGE_MAIN, ...BANNED_ARGS, ...args], {
        cwd: root,
        encoding: 'utf8',
      });
    const unknown = entry(['--bogus']);
    expect(unknown.status).toBe(2);
    expect(unknown.stdout).toBe('');
    expect(unknown.stderr).toContain("BannedWordsUsageError: Unknown option '--bogus'");
    const found = entry([]);
    expect(found.status).toBe(1);
    expect(found.stdout).toBe('banned words: 1 findings\n');
    expect(found.stderr.trimEnd().split('\n').at(-1)).toBe('BannedWordsFoundError: 1 findings');
  });

  it('[BW-26] the last of a repeated option wins', async () => {
    const root = workspace({
      'packages/lint/src/mapping/fates.ts': 'export const httpAdapter = 1;\n',
    });
    const wrong = ['--mapping', 'packages/lint/src/other'];
    const rightLast = await ended(root, [...wrong, ...BANNED_ARGS]);
    expect(rightLast.code).toBe(0);
    const wrongLast = await ended(root, [...BANNED_ARGS, ...wrong]);
    expect(wrongLast.code).toBe(1);
  });
});
