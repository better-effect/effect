import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { RUN_FILES } from '@better-effect/zf-model';
import { fakeFiles, sampleOrder, sampleResult } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { runTargetsOf } from '../src/order-targets.ts';
import { decodeResult, readResult } from '../src/result.ts';
import { renderOrder } from '../src/work-order-text.ts';

const DIR = '/run';
const LIST = ['test', 'jscpd'];
function askingText(): string {
  const requests = [{ kind: 'run-target', target: 'jscpd', project: 'tools' }];
  const sample = sampleResult({ outcome: 'needs-input', effects: [] });
  return JSON.stringify({ ...sample, releaseReason: undefined, requests });
}

async function folderOf(texts: Readonly<Record<string, string>>) {
  const files = fakeFiles();
  for (const [name, text] of Object.entries(texts)) await run(files.runs.write(DIR, name, text));
  return files.runs;
}

async function listIn(texts: Readonly<Record<string, string>>, text = askingText()) {
  const result = decodeResult(JSON.parse(text)) ?? sampleResult({ requests: [] });
  return run(runTargetsOf(await folderOf(texts), DIR, result));
}

async function readWith(order: Parameters<typeof sampleOrder>[0]): Promise<string> {
  const files = await folderOf({
    [RUN_FILES.order]: JSON.stringify(sampleOrder(order)),
    [RUN_FILES.result]: askingText(),
  });
  const { runId, state, vendor } = sampleOrder();
  const read = await run(
    readResult(files, {
      runId,
      state,
      vendor,
      issue: 12,
      runDir: DIR,
      allowed: [],
      done: [],
      pickPosted: false,
    }),
  );
  const value = valueOf(read);
  return value.kind === 'invalid' ? JSON.stringify(value.problems) : value.kind;
}

describe('the targets of an order: unit tests generated from this BDD description: Given a result that asks for a target, When the intake reads it, Then the list of the order decides (OTG-01), an order with no list keeps the list of the code (OTG-02), a result with no such request, a missing order and a broken order give no list (OTG-03), and the order text names the list (OTG-04)', () => {
  it('[OTG-01] the list of the order allows its target (valid)', async () => {
    const order = JSON.stringify(sampleOrder({ runTargets: LIST }));
    expect(valueOf(await listIn({ [RUN_FILES.order]: order }))).toStrictEqual(LIST);
    expect(await readWith({ runTargets: LIST })).toBe('ok');
  });

  it('[OTG-02] an order with no list refuses a target that the code does not list (invalid)', async () => {
    expect(await readWith({})).toContain('/requests/0');
  });

  it('[OTG-03] no such request, no order and a broken order give no list (exceptional)', async () => {
    const order = JSON.stringify(sampleOrder({ runTargets: LIST }));
    expect(
      valueOf(await listIn({ [RUN_FILES.order]: order }, JSON.stringify(sampleResult()))),
    ).toBeUndefined();
    expect(valueOf(await listIn({}))).toBeUndefined();
    expect(valueOf(await listIn({ [RUN_FILES.order]: 'no json' }))).toBeUndefined();
    expect(valueOf(await listIn({ [RUN_FILES.order]: '{}' }))).toBeUndefined();
  });

  it('[OTG-04] the text of an order names its list, or the list of the code (valid)', () => {
    expect(renderOrder(sampleOrder({ runTargets: ['test', 'tools-docs:run'] }))).toContain(
      '`target` (`test`, `tools-docs:run` or a test group `test-<name>`) and `project` (an Nx project name; an entry `a:b`',
    );
    expect(renderOrder(sampleOrder())).toContain(
      '`target` (`test`, `typecheck`, `lint`, `build`, `changed-lint` or a test group `test-<name>`) and `project` (an Nx project name)',
    );
  });
});
