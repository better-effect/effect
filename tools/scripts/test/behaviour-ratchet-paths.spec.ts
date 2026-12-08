import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_ROWS_DIR } from '../../../packages/tools/behaviour-coverage/src/index.ts';
import {
  DEFAULT_LAYOUT,
  DEMO,
  DEMO_SPEC,
  NO_TEST,
  coveredTree,
  expectRise,
  linkFolder,
  makeTree,
  registerRatchetHooks,
  run,
  specRows,
  tempDir,
  titled,
  treeFiles,
  writeFiles,
} from './support/behaviour-ratchet.ts';
import type { Layout, Output } from './support/behaviour-ratchet.ts';

async function uncovered(
  layout: Layout,
  args: (root: string) => readonly string[],
): Promise<Output> {
  const root = makeTree({
    rows: { core: specRows(DEMO) },
    specs: { [DEMO_SPEC]: titled(DEMO) },
    layout,
  });
  writeFiles(root, { [path.join(layout.packages, DEMO_SPEC)]: NO_TEST });
  return run(root, args(root));
}

function relativeArgs(layout: Layout): readonly string[] {
  return ['--rows', layout.rows, '--allow', layout.allow, '--packages-root', layout.packages];
}

const LIBS: Layout = { rows: 'plans/rows', allow: 'plans/allow.json', packages: 'libs' };
const AT_ROOT: Layout = { rows: 'rows', allow: 'allow.json', packages: '.' };
const NESTED: Layout = {
  rows: 'plans/behaviour/rows',
  allow: 'plans/behaviour/allow.json',
  packages: 'code/libs',
};

registerRatchetHooks();

describe('behaviour ratchet: configured paths', () => {
  const layouts: readonly (readonly [string, Layout, (root: string) => readonly string[]])[] = [
    [
      'an absolute rows path and a libs folder',
      LIBS,
      (root: string) => relativeArgs({ ...LIBS, rows: path.join(root, LIBS.rows) }),
    ],
    ['packages at the repository root', AT_ROOT, () => relativeArgs(AT_ROOT)],
    ['nested folders', NESTED, () => relativeArgs(NESTED)],
    [
      'an alias of the repository root',
      DEFAULT_LAYOUT,
      (root: string) => {
        const holder = tempDir('alias');
        linkFolder(holder, 'repository', root);
        return ['--rows', path.join(holder, 'repository', DEFAULT_ROWS_DIR)];
      },
    ],
  ];
  for (const [what, layout, args] of layouts) {
    it(`[RT-14] the base is read at the same tree paths in any layout: ${what} (invalid)`, async () => {
      expectRise(await uncovered(layout, args), 0, 1, [DEMO]);
    });
  }

  for (const [option, file] of [
    ['--rows', 'rows'],
    ['--allow', 'allow.json'],
    ['--packages-root', 'packages'],
  ] as const) {
    it(`[RT-15] a ratchet path outside the repository has no base version: ${option} (exceptional)`, async () => {
      const outside = tempDir('outside');
      const layout: Layout = { rows: 'rows', allow: 'allow.json', packages: 'packages' };
      writeFiles(
        outside,
        treeFiles({ rows: { core: specRows(DEMO) }, specs: { [DEMO_SPEC]: titled(DEMO) }, layout }),
      );
      const value = path.join(outside, file);
      const result = await run(coveredTree(), [option, value]);
      expect(result.text).toContain(
        `--base: ${option} ${value} is outside the repository; it has no base version`,
      );
      expect(result.code).toBe(2);
    });
  }
});
