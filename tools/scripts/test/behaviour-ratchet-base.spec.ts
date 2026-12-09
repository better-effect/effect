import { readFileSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_ALLOW_FILE,
  DEFAULT_ROWS_DIR,
} from '../../../packages/tools/behaviour-coverage/src/index.ts';
import {
  CORE_ROWS,
  DEMO,
  DEMO_SPEC,
  DEMO_SPEC_PATH,
  PENDING,
  SHOWN_SHA_LENGTH,
  allowList,
  commitAll,
  expectCompared,
  expectRise,
  git,
  makeTree,
  mergeBaseOf,
  pendingTree,
  registerRatchetHooks,
  rowLines,
  run,
  specRows,
  tempDir,
  titled,
  treeFiles,
  writeFiles,
} from './support/behaviour-ratchet.ts';
import type { Output } from './support/behaviour-ratchet.ts';
import { parseJson } from '../airlocks/script-io.ts';
import { valueOf } from './support/api-map-results.ts';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');

const UNCREDITED: readonly (readonly [string, (id: string) => string])[] = [
  ['B-core-skip', (id) => `it.skip('[${id}] skipped', () => {});`],
  ['B-core-todo', (id) => `it.todo('[${id}] later');`],
  ['B-core-skip-each', (id) => `test.skip.each([[1]])('[${id}] %s', () => {});`],
  ['B-core-in-skip', (id) => `describe.skip('a', () => { it('[${id}] b', () => {}); });`],
  ['B-core-skip-if', (id) => `it.skipIf(true)('[${id}] conditional', () => {});`],
  ['B-core-run-if-false', (id) => `it.runIf(false)('[${id}] conditional', () => {});`],
  ['B-core-run-if-true', (id) => `it.runIf(true)('[${id}] conditional', () => {});`],
  [
    'B-core-in-skip-if',
    (id) => `describe.skipIf(true)('c', () => { it('[${id}] d', () => {}); });`,
  ],
  ['B-core-fails', (id) => `it.fails('[${id}] expected to fail', () => {});`],
  ['B-core-cell', (id) => `it.each([['[${id}]']])('row %s', () => {});`],
  ['B-core-suite', (id) => `describe('[${id}] group', () => { it('inner', () => {}); });`],
  ['B-core-string', (id) => `export const note = '[${id}]';`],
  ['B-core-comment', (id) => `// [${id}]`],
];

const CREDITED: readonly (readonly [string, (id: string) => string])[] = [
  ['B-core-test', (id) => `test('[${id}] a', () => {});`],
  ['B-core-only', (id) => `it.only('[${id}] b', () => {});`],
  ['B-core-each', (id) => `it.each([[1]])('[${id}] %s', () => {});`],
  ['B-core-concurrent', (id) => `test.concurrent('[${id}] c', async () => {});`],
  ['B-core-template', (id) => `it(\`case \${1} of [${id}]\`, () => {});`],
  ['B-core-in-describe', (id) => `describe('d', () => { it('[${id}] e', () => {}); });`],
  ['B-core-in-each', (id) => `describe.each([[1]])('f %s', () => { it('[${id}] g', () => {}); });`],
];

async function rewritten(
  forms: readonly (readonly [string, (id: string) => string])[],
): Promise<{ readonly result: Output; readonly root: string; readonly ids: readonly string[] }> {
  const ids = forms.map(([id]) => id);
  const root = makeTree({
    rows: { core: specRows(...ids) },
    specs: { [DEMO_SPEC]: titled(...ids) },
  });
  writeFiles(root, { [DEMO_SPEC_PATH]: `${forms.map(([id, line]) => line(id)).join('\n')}\n` });
  return { result: await run(root), root, ids };
}

registerRatchetHooks();

describe('behaviour ratchet: the count of pending rows', () => {
  for (const [form, target] of [
    ['removed', ''],
    ['renamed', `${DEFAULT_ROWS_DIR}/kernel.jsonl`],
  ] as const) {
    it(`[RT-07] a rows file of the base cannot disappear: ${form} (invalid)`, async () => {
      const root = pendingTree();
      if (target === '') {
        unlinkSync(path.join(root, CORE_ROWS));
      } else {
        renameSync(path.join(root, CORE_ROWS), path.join(root, target));
      }
      const result = await run(root);
      expect(result.text).toContain('core: rows file of the base is missing');
      expect(result.code).toBe(1);
    });
  }

  it('[RT-08] dropping an allow-list entry without a test is refused (invalid)', async () => {
    const root = makeTree({
      rows: { core: specRows(DEMO, PENDING) },
      specs: { [DEMO_SPEC]: titled(DEMO) },
      allowed: [PENDING],
    });
    writeFiles(root, { [DEFAULT_ALLOW_FILE]: allowList([]) });
    expectRise(await run(root), 0, 1, [PENDING]);
  });

  it('[RT-09] coverage that landed on main after the branch forked is not blamed on the branch (valid)', async () => {
    const root = pendingTree();
    git(root, 'switch', '-q', 'main');
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(DEMO, PENDING) });
    commitAll(root, 'main moves');
    const tip = git(root, 'rev-parse', 'HEAD').slice(0, SHOWN_SHA_LENGTH);
    git(root, 'switch', '-q', 'work');
    const result = await run(root);
    expect(result.text).not.toContain(tip);
    expectCompared(result, root);
  });

  it('[RT-16] only a title that is registered without a condition covers a row (invalid)', async () => {
    const { result, ids } = await rewritten(UNCREDITED);
    expectRise(result, 0, ids.length, ids);
  });

  it('[RT-16] every unconditional way to register a title keeps the coverage (valid)', async () => {
    const { result, root } = await rewritten(CREDITED);
    expectCompared(result, root);
  });
});

describe('behaviour ratchet: reading the base', () => {
  it('[RT-10] a base that cannot be compared stops the run: a ref that does not exist (exceptional)', async () => {
    const result = await run(pendingTree(), [], 'no-such-ref');
    const [head, gitMessage] = result.text.split('(git fetch origin main)');
    expect(head).toContain('--base no-such-ref: no merge base with HEAD; fetch the ref first');
    expect(gitMessage).toContain('no-such-ref');
    expect(result.code).toBe(2);
  });

  it('[RT-10] a base that cannot be compared stops the run: no shared history (exceptional)', async () => {
    const root = pendingTree();
    git(root, 'branch', 'stranger', git(root, 'commit-tree', 'HEAD^{tree}', '-m', 'unrelated'));
    const result = await run(root, [], 'stranger');
    expect(result.text).toContain(
      '--base stranger: no merge base with HEAD; fetch the ref first (git fetch origin main)',
    );
    expect(result.code).toBe(2);
  });

  it('[RT-11] a folder that is no git repository stops the run (exceptional)', async () => {
    const root = tempDir('plain');
    writeFiles(root, treeFiles({ rows: { core: specRows(DEMO) } }));
    const result = await run(root);
    expect(result.text).toContain(
      '--base main: no merge base with HEAD; fetch the ref first (git fetch origin main)',
    );
    expect(result.code).toBe(2);
  });

  it('[RT-12] a malformed rows line on the base is reported with its base location (exceptional)', async () => {
    const good = rowLines(specRows(DEMO));
    const root = makeTree({
      rows: { core: specRows(DEMO) },
      extra: { [CORE_ROWS]: `${good}{ not json\n` },
    });
    writeFiles(root, { [CORE_ROWS]: good });
    const result = await run(root);
    expect(result.text).toContain(`${mergeBaseOf(root)}:${CORE_ROWS}:2`);
    expect(result.code).toBe(2);
  });

  it('[RT-13] the repository gate compares with origin/main and is never cached (valid)', async () => {
    const read = async (file: string): Promise<unknown> =>
      valueOf(await parseJson(readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8'), file));
    expect(await read('tools/project.json')).toMatchObject({
      targets: {
        'behaviour-coverage': { options: { command: 'nx run tools-behaviour-coverage:run' } },
      },
    });
    expect(await read('packages/tools/behaviour-coverage/project.json')).toMatchObject({
      targets: {
        run: {
          options: {
            command: 'node packages/tools/behaviour-coverage/src/main.ts --base origin/main',
          },
        },
      },
    });
    expect(await read('nx.json')).toMatchObject({
      targetDefaults: { 'behaviour-coverage': { cache: false } },
    });
  });
});
