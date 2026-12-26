import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { err, ok } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { afterEach, describe, expect, it } from '@rstest/core';
import { DRIFT_USAGE, driftOf, main, TOKEN_MESSAGE } from '../src/docs-drift.ts';
import type { ReadGithub } from '../src/docs-drift.ts';

const ARGS: readonly string[] = ['--site', 'docs/site', '--pages', 'web/docs/v4'];
const COMMIT = 'c'.repeat(40);
const TOKEN = 'test-token';
const ENTRY = path.resolve(import.meta.dirname, '../src/docs-drift-main.ts');
const ORDER = {
  pin: { repository: 'Effect-TS/website', commit: '460ba4da', effect: '4.2.0' },
  root: ['runtime'],
  sections: [{ id: 'trait', slugs: ['trait/equal', 'trait/hash'] }],
};

const blob = (file: string): unknown => ({ path: file, type: 'blob' });

const PINNED_FILES: readonly unknown[] = [
  { path: 'web/docs/v4', type: 'tree' },
  blob('web/docs/v4/runtime.mdx'),
  blob('web/docs/v4/trait/equal.mdx'),
  blob('web/docs/v4/trait/hash.md'),
  blob('web/docs/v4/sidebar.json'),
  blob('web/docs/v3/old.mdx'),
];

const tempDirs: string[] = [];

const repo = (order: unknown): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-drift-'));
  tempDirs.push(root);
  mkdirSync(path.join(root, 'docs/site'), { recursive: true });
  writeFileSync(path.join(root, 'docs/site/nav-order.json'), JSON.stringify(order));
  return root;
};

const github =
  (tree: unknown, asked: string[] = []): ReadGithub =>
  async (origin, file, token) => {
    asked.push(`${token} ${origin}${file}`);
    return Promise.resolve(ok(file.includes('/commits/') ? { sha: COMMIT } : tree));
  };

const files = (entries: readonly unknown[]): unknown => ({ tree: entries, truncated: false });

describe('tools/docs-drift', () => {
  const capture = useConsoleCapture();

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('[DND-01] driftOf lists added, removed and moved pages, and nothing for equal lists', () => {
    expect(driftOf(['a/one', 'a/two', 'a/three'], ['b/two', 'a/three', 'a/four'])).toEqual({
      added: ['a/four'],
      removed: ['a/one'],
      moved: [{ from: 'a/two', to: 'b/two' }],
    });
    expect(driftOf(['a/one'], ['a/one'])).toEqual({ added: [], removed: [], moved: [] });
  });

  it('[DND-02] a last segment that two pages share is no move', () => {
    expect(driftOf(['a/intro'], ['c/intro', 'b/intro'])).toEqual({
      added: ['b/intro', 'c/intro'],
      removed: ['a/intro'],
      moved: [],
    });
    expect(driftOf(['b/intro', 'a/intro'], ['c/intro'])).toEqual({
      added: ['c/intro'],
      removed: ['a/intro', 'b/intro'],
      moved: [],
    });
  });

  it('[DND-03] a tree equal to the pin prints three empty lists and exits 0', async () => {
    const asked: string[] = [];
    expect(await main(ARGS, repo(ORDER), TOKEN, github(files(PINNED_FILES), asked))).toBe(0);
    expect(capture.logs).toEqual([
      `docs drift: Effect-TS/website 460ba4da (Effect 4.2.0) -> ${COMMIT}\nadded: 0\nremoved: 0\nmoved: 0`,
    ]);
    expect(asked).toEqual([
      `${TOKEN} https://api.github.com/repos/Effect-TS/website/commits/main`,
      `${TOKEN} https://api.github.com/repos/Effect-TS/website/git/trees/${COMMIT}?recursive=1`,
    ]);
  });

  it('[DND-04] a changed tree prints each page and still exits 0', async () => {
    const tree = files([
      blob('web/docs/v4/trait/equal.mdx'),
      blob('web/docs/v4/traits/hash.mdx'),
      blob('web/docs/v4/trait/order.mdx'),
    ]);
    expect(await main(ARGS, repo(ORDER), TOKEN, github(tree))).toBe(0);
    expect(capture.logs.join('\n').split('\n').slice(1)).toEqual([
      'added: 1',
      '  trait/order',
      'removed: 1',
      '  runtime',
      'moved: 1',
      '  trait/hash -> traits/hash',
    ]);
  });

  it('[DND-05] wrong arguments or no token exit 2 before any request', async () => {
    const asked: string[] = [];
    const read = github(files(PINNED_FILES), asked);
    for (const args of [[], ['--site', 'docs/site'], [...ARGS, '--write']]) {
      expect(await main(args, tmpdir(), TOKEN, read)).toBe(2);
    }
    expect(await main(ARGS, tmpdir(), undefined, read)).toBe(2);
    expect(await main(ARGS, tmpdir(), '', read)).toBe(2);
    expect(capture.errors).toEqual([
      DRIFT_USAGE,
      DRIFT_USAGE,
      DRIFT_USAGE,
      TOKEN_MESSAGE,
      TOKEN_MESSAGE,
    ]);
    expect(asked).toEqual([]);
  });

  it('[DND-06] an unreadable pin file or a failed request exits 2 with its message', async () => {
    expect(await main(ARGS, repo({}), TOKEN, github(files(PINNED_FILES)))).toBe(2);
    const refused: ReadGithub = async () =>
      Promise.resolve(err(new ScriptIoError({ message: 'GET failed: HTTP 404' })));
    expect(await main(ARGS, repo(ORDER), TOKEN, refused)).toBe(2);
    expect(capture.errors).toEqual([
      'nav-order.json must hold pin, root and sections with id and slugs',
      'GET failed: HTTP 404',
    ]);
    expect(capture.logs).toEqual([]);
  });

  it('[DND-07] a truncated, malformed or page-less tree exits 2 and prints no report', async () => {
    const trees: readonly unknown[] = [
      { tree: PINNED_FILES, truncated: true },
      { tree: [{ path: 1 }], truncated: false },
      files([blob('elsewhere/page.mdx')]),
    ];
    for (const tree of trees) expect(await main(ARGS, repo(ORDER), TOKEN, github(tree))).toBe(2);
    expect(capture.errors).toEqual([
      'the tree answer of GitHub is truncated',
      'the tree answer of GitHub holds no list of files',
      'the docs repository has no page under web/docs/v4',
    ]);
    expect(capture.logs).toEqual([]);
  });

  it('[DND-09] the entry file ends with the exit code and the message of main', () => {
    const ended = spawnSync(process.execPath, ['--conditions=@better-effect/source', ENTRY], {
      encoding: 'utf8',
    });
    expect(ended.status).toBe(2);
    expect(ended.stderr).toContain(DRIFT_USAGE);
  });
});
