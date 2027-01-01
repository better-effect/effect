import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { readPackages, resolveMainEntry } from '../package-exports.ts';
import { checkPages, pagesOfEntry, planPages } from '../doc-pages.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const DOCUMENTED: readonly string[] = ['cache', 'schedule', 'schema', 'sync', 'test', 'wire'];

const EMPTY_FENCE = /```dts\n\s*```/u;

const hasDocs = (folder: string): boolean =>
  existsSync(path.join(REPOSITORY, 'packages', folder, 'docs'));

describe('tools/doc-pages-current', () => {
  it('[DP-15] [regression] pages are current, the small packages plan cleanly and nothing is written', () => {
    const before = DOCUMENTED.map(hasDocs);
    expect(checkPages(REPOSITORY, [])).toEqual([]);
    expect(planPages(REPOSITORY, DOCUMENTED).map((plan) => plan.problems)).toEqual(
      DOCUMENTED.map(() => []),
    );
    expect(DOCUMENTED.map(hasDocs)).toEqual(before);
  });

  it('[DP-24] the core package has a page for every export and no page has an empty signature', () => {
    const docs = path.join(REPOSITORY, 'packages', 'core', 'docs');
    expect(hasDocs('core')).toBe(true);
    expect(checkPages(REPOSITORY, ['core'])).toEqual([]);
    expect(planPages(REPOSITORY, ['core']).map((plan) => plan.problems)).toEqual([[]]);
    const empty = readdirSync(docs)
      .filter((name) => name.endsWith('.md'))
      .filter((name) => EMPTY_FENCE.test(readFileSync(path.join(docs, name), 'utf8')));
    expect(empty).toEqual([]);
  });

  it('[DP-25] the lint entry has no alias and no page name shared by two exports', () => {
    expect(planPages(REPOSITORY, ['lint']).map((plan) => plan.problems)).toEqual([[]]);
  });

  it('[DP-26] the lint package has a page for every export and no page has an empty signature', () => {
    const docs = path.join(REPOSITORY, 'packages', 'lint', 'docs');
    expect(hasDocs('lint')).toBe(true);
    expect(checkPages(REPOSITORY, ['lint'])).toEqual([]);
    const plans = planPages(REPOSITORY, ['lint']);
    expect(plans.map((plan) => plan.problems)).toEqual([[]]);
    expect(plans.map((plan) => plan.writes)).toEqual([[]]);
    expect(plans.map((plan) => plan.deletes)).toEqual([[]]);
    const empty = readdirSync(docs)
      .filter((name) => name.endsWith('.md'))
      .filter((name) => EMPTY_FENCE.test(readFileSync(path.join(docs, name), 'utf8')));
    expect(empty).toEqual([]);
  });

  it('[DP-22] only a page directly inside the docs folder of a package counts as generated', () => {
    const paths = [
      'packages/cache/docs/memo.md',
      'packages/cache/docs/sub/memo.md',
      'packages/cache/README.md',
      'docs/memo.md',
    ];
    const answer = spawnSync('git', ['check-attr', 'linguist-generated', '--', ...paths], {
      cwd: REPOSITORY,
      encoding: 'utf8',
    });
    expect(answer.stdout).toBe(
      [
        'packages/cache/docs/memo.md: linguist-generated: true',
        'packages/cache/docs/sub/memo.md: linguist-generated: unspecified',
        'packages/cache/README.md: linguist-generated: unspecified',
        'docs/memo.md: linguist-generated: unspecified',
        '',
      ].join('\n'),
    );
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

  it('[DP-23] [regression] the six documented packages have a docs folder with pages', () => {
    expect(DOCUMENTED.map(hasDocs)).toEqual(DOCUMENTED.map(() => true));
    const pageCounts = DOCUMENTED.map(
      (folder) =>
        readdirSync(path.join(REPOSITORY, 'packages', folder, 'docs')).filter((name) =>
          name.endsWith('.md'),
        ).length,
    );
    expect(pageCounts.map((count) => count > 0)).toEqual(DOCUMENTED.map(() => true));
  });

  it('[DP-33] the kernel plan holds only the names that no other package documents', () => {
    const entry = pagesOfEntry('kernel', path.join(REPOSITORY, 'packages', 'kernel'));
    const titles = [
      'INVALID_ABANDON_AFTER_MESSAGE',
      'INVALID_ON_EXIT_MESSAGE',
      'notImplemented',
      'OpResult',
      'RunnableOp',
      'ValueHandlers',
    ];
    expect(entry).toMatchObject({ value: titles.map((title) => ({ title })) });
  });
});
