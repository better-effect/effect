import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readJsonFile, runCommand } from '@better-effect/tools-io/script-io';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  formatSums,
  listPublishable,
  main,
  packedDocsProblems,
  validatePacked,
} from '../pack-offline.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

const PROJECT_JSON = path.resolve(import.meta.dirname, '../../project.json');
const PACKAGES_ROOT = path.resolve(import.meta.dirname, '../../../packages');
const PACK_TIMEOUT_MS = 120_000;
const PACK_COMMANDS = [
  'nx run-many -t build',
  'node --conditions=@better-effect/source tools/scripts/pack-offline.ts',
];

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Workspace {
  readonly tmp: string;
  readonly root: string;
  readonly out: string;
}

const EXPORTS = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
const GOOD_MANIFEST = {
  name: 'demo',
  version: '0.0.0',
  type: 'module',
  exports: EXPORTS,
  dependencies: { '@better-effect/core': '^0.0.0' },
};
const GOOD_FILES = ['package.json', 'dist/index.js', 'dist/index.d.ts'];
const SOURCE = [
  'export function memo(): number { return 1; }',
  'export interface Memo { readonly size: number }',
  'export const LIMIT = 2;',
  '',
].join('\n');
const PACKED = ['package.json', 'docs/limit.md', 'docs/memo.md'];
const FIX =
  'write it with pnpm nx run tools:doc-pages -- --package demo and list "docs" in "files"';
const LISTED = ['dist', 'docs'];

const tempDirs: string[] = [];
const capture = useConsoleCapture();

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function demoManifest(publishedExports: unknown = EXPORTS): string {
  return JSON.stringify({
    name: 'demo',
    version: '0.0.0',
    type: 'module',
    exports: { '.': { '@better-effect/source': './src/index.ts', ...EXPORTS['.'] } },
    publishConfig: { exports: publishedExports },
    files: ['dist'],
  });
}

function makeWorkspace(options: { readonly built: boolean }): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'pack-'));
  tempDirs.push(tmp);
  const root = path.join(tmp, 'packages');
  write(root, 'demo/package.json', demoManifest());
  if (options.built) {
    write(root, 'demo/dist/index.js', 'export const demo = 1;\n');
    write(root, 'demo/dist/index.d.ts', 'export declare const demo = 1;\n');
  }
  write(root, 'demo/src/index.ts', 'export const demo = 1;\n');
  write(
    root,
    'secret/package.json',
    JSON.stringify({ name: 'secret', version: '0.0.0', private: true }),
  );
  return { tmp, root, out: path.join(tmp, 'out') };
}

async function run(workspace: Workspace): Promise<Output> {
  capture.lines.splice(0);
  const code = await main(
    ['--out', workspace.out, '--packages-root', workspace.root],
    workspace.tmp,
  );
  return { code, text: capture.lines.splice(0).join('\n') };
}

function tarballs(dir: string): readonly string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.tgz'));
}

const docsManifest = (files: readonly string[]): Readonly<Record<string, unknown>> => ({
  name: 'demo',
  version: '0.0.0',
  type: 'module',
  exports: { '.': { '@better-effect/source': './src/index.ts' } },
  publishConfig: { exports: { '.': './dist/index.js' } },
  files,
});

function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'pack-docs-'));
  tempDirs.push(folder);
  return folder;
}

function docsPackage(files: readonly string[], pages: readonly string[]): string {
  const dir = path.join(temporaryFolder(), 'packages', 'demo');
  write(dir, 'package.json', JSON.stringify(docsManifest(files)));
  write(dir, 'src/index.ts', SOURCE);
  write(dir, 'dist/index.js', 'export const LIMIT = 2;\n');
  for (const page of pages) write(dir, `docs/${page}`, `# ${page}\n`);
  return dir;
}

async function packedFiles(dir: string): Promise<readonly string[]> {
  const out = temporaryFolder();
  assertOk(await runCommand('pnpm', ['pack', '--pack-destination', out], { cwd: dir }));
  const [tarball = ''] = tarballs(out);
  const listed = assertOk(await runCommand('tar', ['-tzf', path.join(out, tarball)], {}));
  return listed
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.slice('package/'.length));
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('pack-offline', () => {
  it('[PK-01] a built package is packed and summed', async () => {
    const workspace = makeWorkspace({ built: true });
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out)).toStrictEqual(['demo-0.0.0.tgz']);
    const sums = readFileSync(path.join(workspace.out, 'SHA256SUMS'), 'utf8');
    expect(sums).toMatch(/^[0-9a-f]{64} {2}demo-0\.0\.0\.tgz$/m);
  });

  it('[PK-02] private packages are skipped', async () => {
    const workspace = makeWorkspace({ built: true });
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out).some((name) => name.startsWith('secret'))).toBe(false);
  });

  it('[PK-03] stale tarballs are removed before packing', async () => {
    const workspace = makeWorkspace({ built: true });
    write(workspace.out, 'old-0.0.0.tgz', 'stale');
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(tarballs(workspace.out)).not.toContain('old-0.0.0.tgz');
    const sums = readFileSync(path.join(workspace.out, 'SHA256SUMS'), 'utf8');
    expect(sums).not.toContain('old-0.0.0.tgz');
  });

  it('[PK-04] every exported file must be inside the tarball', () => {
    expect(validatePacked(GOOD_MANIFEST, GOOD_FILES)).toStrictEqual([]);
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { '.': { types: './dist/index.d.ts', default: './dist/missing.js' } },
    };
    const problems = validatePacked(manifest, GOOD_FILES);
    expect(problems.join('\n')).toContain('./dist/missing.js');
  });

  it('[PK-05] the packed manifest must not leak development settings', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      dependencies: { '@better-effect/core': 'workspace:^' },
      exports: { '.': { '@better-effect/source': './src/index.ts', ...EXPORTS['.'] } },
    };
    const problems = validatePacked(manifest, [...GOOD_FILES, 'src/index.ts']);
    const text = problems.join('\n');
    expect(text).toContain('workspace:');
    expect(text).toContain('@better-effect/source');
  });

  it('[PK-06] sources and specs must not be packed', () => {
    const problems = validatePacked(GOOD_MANIFEST, [
      ...GOOD_FILES,
      'src/index.ts',
      'test/a.spec.ts',
    ]);
    const text = problems.join('\n');
    expect(text).toContain('src/index.ts');
    expect(text).toContain('test/a.spec.ts');
  });

  it('[PK-09] a glob subpath export is matched against the packed file list (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './presets/oxlint/*.json': './presets/oxlint/*.json' },
    };
    const files = [...GOOD_FILES, 'presets/oxlint/recommended.json', 'presets/oxlint/strict.json'];
    expect(validatePacked(manifest, files)).toStrictEqual([]);
  });

  it('[PK-10] a glob export that matches no packed file is still an error (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './presets/oxlint/*.json': './presets/oxlint/*.json' },
    };
    expect(validatePacked(manifest, GOOD_FILES).join('\n')).toContain('./presets/oxlint/*.json');
    const other = [...GOOD_FILES, 'presets/oxlint/readme.md'];
    expect(validatePacked(manifest, other).join('\n')).toContain('./presets/oxlint/*.json');
  });

  it('[PK-11] a non-glob export behaves as before next to a glob export (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: {
        ...EXPORTS,
        './package.json': './package.json',
        './missing': './dist/missing.js',
        './presets/oxlint/*.json': './presets/oxlint/*.json',
      },
    };
    const files = [...GOOD_FILES, 'presets/oxlint/recommended.json'];
    const problems = validatePacked(manifest, files);
    expect(problems).toHaveLength(1);
    expect(problems.join('\n')).toContain('./dist/missing.js');
  });

  it('[PK-12] a glob export with a star in the directory part is matched too (T-1005)', () => {
    const manifest = {
      ...GOOD_MANIFEST,
      exports: { ...EXPORTS, './data/*': './data/*/index.json' },
    };
    expect(validatePacked(manifest, [...GOOD_FILES, 'data/a/index.json'])).toStrictEqual([]);
    const problems = validatePacked(manifest, [...GOOD_FILES, 'data/a/other.json']);
    expect(problems.join('\n')).toContain('./data/*/index.json');
  });

  it('[PK-07] a package without build output is an environment error', async () => {
    const workspace = makeWorkspace({ built: false });
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('run the build first');
  });

  it('[PK-08] SHA256SUMS format is stable', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    const text = formatSums([
      { file: 'b.tgz', sha256: hashB },
      { file: 'a.tgz', sha256: hashA },
    ]);
    expect(text).toBe(`${hashA}  a.tgz\n${hashB}  b.tgz\n`);
  });

  it('[PK-13] [regression] an argument the script does not know is refused with exit 2', async () => {
    const workspace = makeWorkspace({ built: true });
    capture.lines.splice(0);
    const code = await main(['--bogus'], workspace.tmp);
    expect(code).toBe(2);
    expect(capture.lines.splice(0).join('\n')).toBe('invalid argument: --bogus');
    expect(existsSync(workspace.out)).toBe(false);
  });

  it('[PK-14] [regression] a packed manifest with a problem exits 1 and still writes the sums (invalid)', async () => {
    const workspace = makeWorkspace({ built: true });
    write(
      workspace.root,
      'demo/package.json',
      demoManifest({ '.': { types: './dist/index.d.ts', default: './dist/missing.js' } }),
    );
    const result = await run(workspace);
    expect(result.code).toBe(1);
    expect(result.text).toContain('demo: exported file ./dist/missing.js is not in the tarball');
    const sums = readFileSync(path.join(workspace.out, 'SHA256SUMS'), 'utf8');
    expect(sums).toMatch(/^[0-9a-f]{64} {2}demo-0\.0\.0\.tgz$/m);
  });

  it('[PK-15] [regression] a package that pnpm refuses to pack exits 2 and writes no sums (exceptional)', async () => {
    const workspace = makeWorkspace({ built: true });
    write(workspace.root, 'demo/package.json', JSON.stringify({ name: 'demo', files: ['dist'] }));
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).not.toBe('');
    expect(existsSync(path.join(workspace.out, 'SHA256SUMS'))).toBe(false);
  });

  it('[PK-16] the pack target builds all packages, then runs the script with the source condition', () => {
    const project: unknown = JSON.parse(readFileSync(PROJECT_JSON, 'utf8'));
    expect(project).toMatchObject({
      targets: { pack: { options: { commands: PACK_COMMANDS, parallel: false } } },
    });
  });

  it('[PK-156] a tarball with one page for each public export has no problem (valid)', () => {
    const dir = docsPackage(LISTED, ['limit.md', 'memo.md']);
    expect(packedDocsProblems(dir, docsManifest(LISTED), PACKED)).toStrictEqual([]);
  });

  it('[PK-157] a missing page names every export that it documents (invalid)', () => {
    const dir = docsPackage(LISTED, ['limit.md']);
    const packed = ['package.json', 'docs/limit.md'];
    expect(packedDocsProblems(dir, docsManifest(LISTED), packed)).toStrictEqual([
      `export memo has no page docs/memo.md in the tarball; ${FIX}`,
      `export Memo has no page docs/memo.md in the tarball; ${FIX}`,
    ]);
  });

  it('[PK-158] each packed page of a name that is no longer exported is a problem (invalid)', () => {
    const dir = docsPackage(LISTED, ['limit.md', 'memo.md', 'gone.md', 'lost.md']);
    const packed = [...PACKED, 'docs/gone.md', 'docs/lost.md'];
    expect(packedDocsProblems(dir, docsManifest(LISTED), packed)).toStrictEqual([
      'docs/gone.md is no page of a public export; delete it or export its name again',
      'docs/lost.md is no page of a public export; delete it or export its name again',
    ]);
  });

  it('[PK-159] a manifest that lists docs needs the pages also when the folder is gone (exceptional)', () => {
    const dir = docsPackage(LISTED, []);
    expect(packedDocsProblems(dir, docsManifest(LISTED), ['package.json'])).toStrictEqual([
      `export LIMIT has no page docs/limit.md in the tarball; ${FIX}`,
      `export memo has no page docs/memo.md in the tarball; ${FIX}`,
      `export Memo has no page docs/memo.md in the tarball; ${FIX}`,
    ]);
  });

  it('[PK-160] a package with no doc pages and no docs entry is left alone (valid)', () => {
    const dir = docsPackage(['dist'], []);
    expect(packedDocsProblems(dir, docsManifest(['dist']), ['package.json'])).toStrictEqual([]);
  });

  it('[PK-161] the pack command exits 1 when files leaves the pages out (invalid)', async () => {
    const root = path.dirname(docsPackage(['dist'], ['limit.md', 'memo.md']));
    const out = temporaryFolder();
    capture.lines.splice(0);
    const code = await main(['--out', out, '--packages-root', root], root);
    expect(code).toBe(1);
    expect(capture.lines.splice(0)).toStrictEqual([
      `demo: export LIMIT has no page docs/limit.md in the tarball; ${FIX}`,
      `demo: export memo has no page docs/memo.md in the tarball; ${FIX}`,
      `demo: export Memo has no page docs/memo.md in the tarball; ${FIX}`,
    ]);
  });

  it(
    '[PK-162] every package with a docs folder ships the page of every public export (valid)',
    async () => {
      const packages = listPublishable(PACKAGES_ROOT).filter(({ dir }) =>
        existsSync(path.join(dir, 'docs')),
      );
      expect(packages.length).toBeGreaterThan(0);
      for (const { dir, name } of packages) {
        const manifest = assertOk(await readJsonFile(path.join(dir, 'package.json'), name));
        const problems = packedDocsProblems(dir, manifest, await packedFiles(dir));
        expect({ name, problems }).toStrictEqual({ name, problems: [] });
      }
    },
    PACK_TIMEOUT_MS,
  );

  it('[PK-163] a package with no main entry gives the message of the page reader (exceptional)', () => {
    const dir = docsPackage(LISTED, ['limit.md', 'memo.md']);
    const manifest = { name: 'demo', files: LISTED };
    write(dir, 'package.json', JSON.stringify(manifest));
    expect(packedDocsProblems(dir, manifest, PACKED)).toStrictEqual([
      'demo: package.json "exports" has no "." entry',
    ]);
  });

  it('[PK-164] a kernel tarball needs no page of a name that core documents (valid, invalid)', () => {
    const root = path.join(temporaryFolder(), 'packages');
    const core = path.join(root, 'core');
    const kernel = path.join(root, 'kernel');
    for (const dir of [core, kernel]) {
      const name = path.basename(dir);
      write(dir, 'package.json', JSON.stringify({ ...docsManifest(LISTED), name }));
      write(dir, 'src/index.ts', SOURCE);
    }
    write(core, 'docs/memo.md', '# memo\n\n## `memo`\n\n## `Memo`\n\n## Examples\n');
    const manifest = docsManifest(LISTED);
    const packed = ['package.json', 'docs/limit.md'];
    expect(packedDocsProblems(kernel, manifest, packed)).toStrictEqual([]);
    expect(packedDocsProblems(kernel, manifest, [...packed, 'docs/memo.md'])).toStrictEqual([
      'docs/memo.md is no page of a public export; delete it or export its name again',
    ]);
  });
});
