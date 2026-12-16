import { mkdirSync, renameSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PACKAGES_ROOT } from '../../../packages/tools/behaviour-coverage/src/index.ts';
import {
  CORE_ROWS,
  DEFAULT_LAYOUT,
  DEMO,
  DEMO_SPEC,
  coveredTree,
  expectRise,
  linkFolder,
  makeTree,
  pendingTree,
  registerRatchetHooks,
  rowLines,
  run,
  specRows,
  titled,
  writeFiles,
} from './support/behaviour-ratchet.ts';
import type { Files, Layout } from './support/behaviour-ratchet.ts';

const LINK_MESSAGE =
  /goes through the symbolic link \S+ \(([^)]*)\); ratchet paths must be real paths inside the repository/;

const OLD_LAYOUT: Layout = { ...DEFAULT_LAYOUT, rows: 'old/rows' };
const OLD_ROWS = rowLines(specRows(DEMO));

function linkTree(links: Files): string {
  return makeTree({
    rows: { core: specRows(DEMO) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
    layout: OLD_LAYOUT,
    extra: { 'new/rows/README.md': 'no rows here\n' },
    links,
  });
}

function replaceLink(root: string, link: string, rowsFile: string): void {
  unlinkSync(path.join(root, link));
  writeFiles(root, { [rowsFile]: OLD_ROWS });
}

interface LinkCase {
  readonly value: string;
  readonly component: string;
  readonly sides: readonly string[];
  readonly arrange: () => string;
}

const LINK_CASES: readonly (readonly [string, LinkCase])[] = [
  [
    'the branch retargets it',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['in the working tree', 'at the base'],
      arrange: () => {
        const root = linkTree({ 'rows-link': 'old/rows' });
        unlinkSync(path.join(root, 'rows-link'));
        linkFolder(root, 'rows-link', 'new/rows');
        return root;
      },
    },
  ],
  [
    'it is only in the working tree',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['in the working tree'],
      arrange: () => {
        const root = linkTree({});
        linkFolder(root, 'rows-link', 'old/rows');
        return root;
      },
    },
  ],
  [
    'it is only at the base',
    {
      value: 'rows-link',
      component: 'rows-link',
      sides: ['at the base'],
      arrange: () => {
        const root = linkTree({ 'rows-link': 'old/rows' });
        replaceLink(root, 'rows-link', 'rows-link/core.jsonl');
        return root;
      },
    },
  ],
  [
    'a folder above the rows folder is a link at the base',
    {
      value: 'holder/rows',
      component: 'holder',
      sides: ['at the base'],
      arrange: () => {
        const root = linkTree({ holder: 'old' });
        replaceLink(root, 'holder', 'holder/rows/core.jsonl');
        return root;
      },
    },
  ],
];

function moveBehindLink(root: string, from: string, to: string, type: 'dir' | 'file'): void {
  mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
  renameSync(path.join(root, from), path.join(root, to));
  symlinkSync(
    path.relative(path.dirname(path.join(root, from)), path.join(root, to)),
    path.join(root, from),
    type,
  );
}

registerRatchetHooks();

describe('behaviour ratchet: symbolic links', () => {
  it('[RT-02] [regression] a covering title behind a linked test folder gives no credit (invalid)', async () => {
    const root = coveredTree();
    moveBehindLink(root, `${DEFAULT_PACKAGES_ROOT}/core/test`, 'elsewhere/core-test', 'dir');
    expectRise(await run(root), 0, 1, [DEMO]);
  });

  it('[RT-07] [regression] a rows file replaced by a link to a copy counts as missing (invalid)', async () => {
    const root = pendingTree();
    moveBehindLink(root, CORE_ROWS, 'elsewhere/core.jsonl', 'file');
    const result = await run(root);
    expect(result.text).toContain('core: rows file of the base is missing');
    expect(result.code).toBe(1);
  });

  for (const [what, { value, component, sides, arrange }] of LINK_CASES) {
    it(`[RT-17] a symbolic link inside the repository is not a ratchet path: ${what} (exceptional)`, async () => {
      const result = await run(arrange(), ['--rows', value]);
      expect(result.text).toContain(
        `--base: --rows ${value} goes through the symbolic link ${component} (`,
      );
      expect(sides).toContain(LINK_MESSAGE.exec(result.text)?.[1]);
      expect(result.code).toBe(2);
    });
  }
});
