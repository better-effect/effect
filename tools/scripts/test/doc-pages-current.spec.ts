import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readPackages, resolveMainEntry } from '../api-map-workspace.ts';
import { checkPages } from '../doc-pages.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const DOCUMENTED: readonly string[] = ['cache', 'schedule', 'schema', 'test', 'wire'];

const hasDocs = (folder: string): boolean =>
  existsSync(path.join(REPOSITORY, 'packages', folder, 'docs'));

describe('tools/doc-pages-current', () => {
  it('[DP-15] every package with a docs folder has current pages', () => {
    expect(checkPages(REPOSITORY, [])).toEqual([]);
    expect(DOCUMENTED.filter((folder) => !hasDocs(folder))).toEqual([]);
    expect(hasDocs('sync')).toBe(false);
  });

  it('[DP-16] [regression] the workspace readers that the generator reuses are still exported', () => {
    const folder = readPackages(REPOSITORY).get('@better-effect/cache');
    expect(folder).toBe(path.join(REPOSITORY, 'packages/cache'));
    expect(resolveMainEntry(String(folder), '.').file).toBe(
      path.join(REPOSITORY, 'packages/cache/src/index.ts'),
    );
  });

  it('[DP-17] the doc-pages target runs the generator without a cache', () => {
    const project: unknown = JSON.parse(
      readFileSync(path.join(REPOSITORY, 'tools/project.json'), 'utf8'),
    );
    expect(project).toMatchObject({
      targets: {
        'doc-pages': {
          cache: false,
          executor: 'nx:run-commands',
          options: { command: 'node tools/scripts/doc-pages.ts' },
        },
      },
    });
  });
});
