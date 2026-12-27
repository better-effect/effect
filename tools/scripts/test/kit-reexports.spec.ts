import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { discoverKitPackages, main, renderSubpath } from '../kit-reexports.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const WRITE_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/kit-reexports.ts --write';
const LINE_WIDTH = 100;
const TOOLING_TIMEOUT_MS = 120_000;
const tempDirs: string[] = [];
const capture = useConsoleCapture();

interface Fixture {
  readonly tags: readonly string[];
  readonly isPrivate?: boolean;
  readonly index?: string;
}

function writeFixtureFile(root: string, relative: string, content: string): void {
  const target = path.join(root, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function workspace(packages: Readonly<Record<string, Fixture>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'kit-reexports-'));
  tempDirs.push(root);
  mkdirSync(path.join(root, 'packages/kit/src'), { recursive: true });
  for (const [name, fixture] of Object.entries(packages)) {
    const folder = `packages/${name}`;
    writeFixtureFile(root, `${folder}/project.json`, JSON.stringify({ name, tags: fixture.tags }));
    writeFixtureFile(
      root,
      `${folder}/package.json`,
      JSON.stringify({ name: `@better-effect/${name}`, private: fixture.isPrivate === true }),
    );
    if (fixture.index !== undefined) {
      writeFixtureFile(root, `${folder}/src/index.ts`, fixture.index);
    }
  }
  return root;
}

function fileOf(root: string, name: string): string {
  return readFileSync(path.join(root, 'packages/kit/src', `${name}.ts`), 'utf8');
}

function singleLine(names: readonly string[]): string {
  return `export { ${names.join(', ')} } from '@better-effect/core';`;
}

const FILL_WIDTH = LINE_WIDTH - singleLine(['a', 'x']).length + 1;

const ALPHA_INDEX = [
  "export type { Imported } from './imported.ts';",
  'export const retry = (): number => 1;',
  'export class Backoff {}',
  'export interface Policy { readonly limit: number }',
  'export type Options = { readonly delay: number };',
  '',
].join('\n');

const ALPHA_SUBPATH = [
  "export { Backoff, retry } from '@better-effect/alpha';",
  "export type { Imported, Options, Policy } from '@better-effect/alpha';",
  '',
].join('\n');

const LIBRARY: Fixture = { tags: ['scope:lib', 'type:package'] };

function alpha(): Fixture {
  return { ...LIBRARY, index: ALPHA_INDEX };
}

function withImported(root: string): string {
  writeFixtureFile(root, 'packages/alpha/src/imported.ts', 'export interface Imported {}\n');
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('kit-reexports: the text of one subpath file', () => {
  it('[KR-01] values and types are listed one by one, sorted, values first', () => {
    const text = renderSubpath('schedule', {
      values: ['retry', 'Backoff'],
      types: ['Policy', 'Options'],
    });
    expect(text).toBe(
      [
        "export { Backoff, retry } from '@better-effect/schedule';",
        "export type { Options, Policy } from '@better-effect/schedule';",
        '',
      ].join('\n'),
    );
  });

  it('[KR-02] a list that fits in 100 characters is one line and a longer list has one name per line', () => {
    const fitting = ['a', 'x'.repeat(FILL_WIDTH)];
    const overflowing = ['a', 'x'.repeat(FILL_WIDTH + 1)];
    expect(singleLine(fitting)).toHaveLength(LINE_WIDTH);
    expect(renderSubpath('core', { values: fitting, types: [] })).toBe(`${singleLine(fitting)}\n`);
    expect(renderSubpath('core', { values: overflowing, types: [] })).toBe(
      `export {\n  a,\n  ${'x'.repeat(FILL_WIDTH + 1)},\n} from '@better-effect/core';\n`,
    );
  });

  it('[KR-03] a package that exports nothing gives an empty export, and a list of one kind gives one statement', () => {
    expect(renderSubpath('sync', { values: [], types: [] })).toBe('export {};\n');
    expect(renderSubpath('core', { values: ['run'], types: [] })).toBe(
      "export { run } from '@better-effect/core';\n",
    );
    expect(renderSubpath('core', { values: [], types: ['Op'] })).toBe(
      "export type { Op } from '@better-effect/core';\n",
    );
  });

  it('[KR-11] names sort by code unit, so a capital letter comes before a small one', () => {
    expect(renderSubpath('core', { values: ['alpha', 'Zeta'], types: [] })).toBe(
      "export { Zeta, alpha } from '@better-effect/core';\n",
    );
  });
});

describe('kit-reexports: which packages get a subpath', () => {
  it('[KR-04] public core, package and testkit projects are listed in name order, nothing else', async () => {
    const root = workspace({
      zeta: LIBRARY,
      alpha: { tags: ['scope:lib', 'type:core'] },
      probe: { tags: ['scope:lib', 'type:testkit'] },
      hidden: { ...LIBRARY, isPrivate: true },
      kernel: { tags: ['scope:lib', 'type:kernel'] },
      lint: { tags: ['scope:tooling', 'type:plugin'] },
      kit: { tags: ['scope:kit', 'type:kit'], isPrivate: true },
    });
    expect(await discoverKitPackages(root)).toStrictEqual(['alpha', 'probe', 'zeta']);
  });

  it('[KR-05] a listed package without src/index.ts is an error that names its folder', async () => {
    const root = workspace({ broken: LIBRARY });
    expect(await main([], root)).toBe(1);
    expect(capture.errors.join('\n')).toContain('broken');
  });

  it('[ACL-60] a package with no src/index.ts gives a ScriptIoError failure that says the file is missing', async () => {
    const root = workspace({ broken: LIBRARY });
    expect(await main([], root)).toBe(1);
    expect(capture.errors).toStrictEqual([
      'kit-reexports: packages/broken: packages/broken/src/index.ts is missing',
    ]);
  });
});

describe('kit-reexports: the check and the writer', () => {
  it('[KR-06] the check lists every stale and missing file and ends with the write command, and the write makes the next check clean', async () => {
    const root = withImported(
      workspace({ alpha: alpha(), beta: { ...LIBRARY, index: 'export {};\n' } }),
    );
    writeFixtureFile(root, 'packages/kit/src/alpha.ts', 'export {};\n');
    expect(await main(['--check'], root)).toBe(1);
    const lines = capture.lines.join('\n').split('\n');
    expect(lines.filter((line) => line.includes('packages/kit/src/alpha.ts'))).toHaveLength(1);
    expect(lines.filter((line) => line.includes('packages/kit/src/beta.ts'))).toHaveLength(1);
    expect(lines.at(-1)).toBe(WRITE_COMMAND);
    capture.lines.splice(0);
    expect(await main(['--write'], root)).toBe(0);
    expect(await main([], root)).toBe(0);
    expect(capture.lines.join('\n')).not.toContain(WRITE_COMMAND);
  });

  it('[KR-08] the writer lists the values of a package apart from its types, with a class as a value and a re-exported type as a type', async () => {
    const root = withImported(workspace({ alpha: alpha() }));
    expect(await main(['--write'], root)).toBe(0);
    expect(fileOf(root, 'alpha')).toBe(ALPHA_SUBPATH);
  });

  it('[KR-09] a package without a public name gets an empty export file', async () => {
    const root = workspace({ beta: { ...LIBRARY, index: 'export {};\n' } });
    expect(await main(['--write'], root)).toBe(0);
    expect(fileOf(root, 'beta')).toBe('export {};\n');
  });

  it('[KR-10] an unknown argument is a usage error and writes nothing', async () => {
    const root = withImported(workspace({ alpha: alpha() }));
    expect(await main(['--rewrite'], root)).toBe(2);
    expect(capture.errors.join('\n')).toContain('--rewrite');
    expect(() => fileOf(root, 'alpha')).toThrow('ENOENT');
  });

  it(
    '[KR-07] the committed kit files equal the generated ones for this repository',
    async () => {
      expect(await main(['--check'], REPO_ROOT)).toBe(0);
      expect(capture.errors).toStrictEqual([]);
    },
    TOOLING_TIMEOUT_MS,
  );
});
