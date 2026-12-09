import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_PACKAGES_ROOT,
  DEFAULT_ROWS_DIR,
} from '../../../packages/tools/behaviour-coverage/src/index.ts';
import {
  ADDED,
  CORE_ROWS,
  DEMO,
  DEMO_SPEC,
  DEMO_SPEC_PATH,
  NO_TEST,
  PENDING,
  coveredTree,
  expectCompared,
  expectRise,
  makeTree,
  pendingTree,
  registerRatchetHooks,
  rowLines,
  run,
  specRows,
  titled,
  writeFiles,
} from './support/behaviour-ratchet.ts';
import { parseJson } from '../airlocks/script-io.ts';
import { valueOf } from './support/api-map-results.ts';

const ESCAPED_TITLE = `it('\\u005b${DEMO}] checks the feature', () => {});\n`;

function isMessageList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

async function jsonErrors(text: string): Promise<readonly string[] | undefined> {
  const report = valueOf(await parseJson(text, 'the JSON report'));
  expect(report).toHaveProperty('packages');
  if (typeof report !== 'object' || report === null || !('errors' in report)) {
    return undefined;
  }
  const errors: unknown = report.errors;
  assert(isMessageList(errors), `"errors" is not a list of messages: ${JSON.stringify(errors)}`);
  return errors;
}

registerRatchetHooks();

describe('behaviour ratchet: the count of pending rows', () => {
  it('[RT-01] a tree with pending rows and no change passes and names the merge base (valid)', async () => {
    const root = pendingTree();
    expectCompared(await run(root), root);
  });

  it('[RT-01] a tree with pending rows and no change passes: the JSON report is one object (valid)', async () => {
    const result = await run(pendingTree(), ['--json']);
    expect(result.code).toBe(0);
    expect(await jsonErrors(result.text)).toBeUndefined();
  });

  it('[RT-02] a mention is not coverage once the test title is gone: the JSON report holds it (invalid)', async () => {
    const root = coveredTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: NO_TEST });
    const result = await run(root, ['--json']);
    expect(result.code).toBe(1);
    const rise = (await jsonErrors(result.text))?.find((message) =>
      message.includes('core: pending spec rows rose from 0 to 1 since main'),
    );
    expect(rise?.split('for:')[1]).toContain(DEMO);
  });

  for (const [form, file, before, after] of [
    ['a mention is left', DEMO_SPEC, titled(DEMO), `/*\n[${DEMO}] checks\n*/\n// [${DEMO}]\n`],
    ['the base title is escaped', DEMO_SPEC, ESCAPED_TITLE, NO_TEST],
    ['the file name is not ASCII', 'core/test/café.spec.ts', titled(DEMO), NO_TEST],
  ] as const) {
    it(`[RT-02] a mention is not coverage once the test title is gone: ${form} (invalid)`, async () => {
      const root = coveredTree(file, before);
      writeFiles(root, { [`${DEFAULT_PACKAGES_ROOT}/${file}`]: after });
      expectRise(await run(root), 0, 1, [DEMO]);
    });
  }

  for (const [form, rows] of [
    ['a new row', specRows(DEMO)],
    [
      'an open row that becomes a spec row',
      [...specRows(DEMO), { id: ADDED, kind: 'open' as const }],
    ],
  ] as const) {
    it(`[RT-03] a new spec row without a test is refused: ${form} (invalid)`, async () => {
      const root = makeTree({ rows: { core: rows }, specs: { [DEMO_SPEC]: titled(DEMO) } });
      writeFiles(root, { [CORE_ROWS]: rowLines(specRows(DEMO, ADDED)) });
      expectRise(await run(root), 0, 1, [ADDED]);
    });
  }

  it('[RT-04] the count is per package, so swapping one covered row for another passes (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(PENDING) });
    expectCompared(await run(root), root);
  });

  it('[RT-05] covering a pending row passes and the report shows it (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [DEMO_SPEC_PATH]: titled(DEMO, PENDING) });
    const result = await run(root);
    expect(result.text).toContain('core: 2/2 spec rows covered');
    expectCompared(result, root);
  });

  it('[RT-06] the first rows file of a package sets its own start (valid)', async () => {
    const root = pendingTree();
    writeFiles(root, { [`${DEFAULT_ROWS_DIR}/wire.jsonl`]: rowLines(specRows('B-wire-new')) });
    expectCompared(await run(root), root);
  });
});
