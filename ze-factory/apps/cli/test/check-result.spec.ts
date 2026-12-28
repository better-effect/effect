import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import {
  fakeFiles,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  sampleOrder,
  sampleResult,
} from '@better-effect/zf-testkit';
import type { WorkOrder, ResultFile } from '@better-effect/zf-model';
import { checkResultArgs, checkResultFile, CHECK_RESULT_USAGE } from '../src/check-result.ts';

const DIR = SAMPLE_RUN_DIR;
const TMP = `${DIR}/result.json.tmp`;

function order(patch: Partial<WorkOrder> = {}): string {
  return JSON.stringify(
    sampleOrder({ state: 'green', allowedEffects: ['comment', 'push'], ...patch }),
  );
}

function resultOf(patch: Partial<ResultFile> = {}): string {
  return JSON.stringify(sampleResult(patch));
}

async function check(texts: Readonly<Record<string, string>>, file = TMP) {
  const files = fakeFiles();
  for (const [name, text] of Object.entries(texts)) await run(files.runs.write(DIR, name, text));
  const before = files.runFiles();
  const got = await run(checkResultFile(files.runs, file));
  if (got.kind !== 'ok') return unreachable(`expected ok, got ${got.kind}`);
  expect(files.runFiles()).toStrictEqual(before);
  return got.value;
}

describe('check-result: unit tests generated from this BDD description: Given a result file in a run folder that holds work-order.json, When the command reads it with no network and no write, Then a good file gives the line check-result: ok and code 0 (CHR-01), a wrong schema or a broken effect rule gives each problem with its place and code 1 (CHR-02, CHR-03, CHR-04, CHR-05), a file that is not JSON gives code 1 (CHR-06), a missing file or order gives code 2 with the reason (CHR-07), the arguments need one file (CHR-08), and the file may have any name inside the run folder (CHR-09)', () => {
  it('[CHR-01] a good result file gives ok, code 0 and a note about what the command does not check (valid)', async () => {
    const report = await check({
      'work-order.json': order(),
      'result.json.tmp': resultOf(),
    });
    expect(report.code).toBe(0);
    expect(report.lines[0]).toBe('check-result: ok');
    expect(report.lines.join('\n')).toContain('not checked here');
  });

  it('[CHR-02] an outcome that the schema does not know gives code 1 and the place of the problem (invalid)', async () => {
    const report = await check({
      'work-order.json': order(),
      'result.json.tmp': JSON.stringify({ ...sampleResult(), outcome: 'finished' }),
    });
    expect(report.code).toBe(1);
    expect(report.lines[0]).toMatch(/^check-result: \d+ problems?$/u);
    expect(report.lines.some((line) => line.includes('outcome'))).toBe(true);
  });

  it('[CHR-03] a blocked result with no record gives the rule of the intake (invalid)', async () => {
    const report = await check({
      'work-order.json': order(),
      'result.json.tmp': resultOf({
        outcome: 'blocked',
        releaseReason: 'blocked',
        cause: 'the plan is wrong',
      }),
    });
    expect(report.code).toBe(1);
    expect(report.lines.join('\n')).toContain('record');
  });

  it('[CHR-04] an effect kind that the order does not allow is named (invalid)', async () => {
    const report = await check({
      'work-order.json': order({ allowedEffects: ['comment'] }),
      'result.json.tmp': resultOf({ effects: [{ kind: 'push' }] }),
    });
    expect(report.code).toBe(1);
    expect(report.lines.join('\n')).toContain('push');
  });

  it('[CHR-05] a blocked result with a push is refused as at the intake (invalid)', async () => {
    const report = await check({
      'work-order.json': order({ allowedEffects: ['add-label', 'push'] }),
      'result.json.tmp': resultOf({
        outcome: 'blocked',
        releaseReason: 'blocked',
        cause: 'a question',
        effects: [{ kind: 'add-label', label: 'wait:owner' }, { kind: 'push' }],
      }),
    });
    expect(report.code).toBe(1);
    expect(report.lines.join('\n')).toContain('has no push');
  });

  it('[CHR-06] a file that is not JSON gives code 1 (invalid)', async () => {
    const report = await check({ 'work-order.json': order(), 'result.json.tmp': '{not json' });
    expect(report.code).toBe(1);
    expect(report.lines.join('\n')).toContain('not valid JSON');
  });

  it('[CHR-07] a missing result file and a missing or broken order give code 2 with the reason (exceptional)', async () => {
    const none = await check({ 'work-order.json': order() });
    expect(none.code).toBe(2);
    expect(none.lines.join('\n')).toContain('no such file');
    const noOrder = await check({ 'result.json.tmp': resultOf() });
    expect(noOrder.code).toBe(2);
    expect(noOrder.lines.join('\n')).toContain('work-order.json');
    const broken = await check({ 'work-order.json': '{}', 'result.json.tmp': resultOf() });
    expect(broken.code).toBe(2);
    expect(broken.lines.join('\n')).toContain('work-order.json');
  });

  it('[CHR-08] the arguments are one file, and anything else gives the usage text (invalid)', () => {
    expect(checkResultArgs(['/run/result.json.tmp'])).toStrictEqual({
      kind: 'file',
      file: '/run/result.json.tmp',
    });
    expect(checkResultArgs([])).toStrictEqual({ kind: 'usage', text: CHECK_RESULT_USAGE });
    expect(checkResultArgs(['a', 'b'])).toStrictEqual({ kind: 'usage', text: CHECK_RESULT_USAGE });
    expect(checkResultArgs(['--help'])).toStrictEqual({ kind: 'usage', text: CHECK_RESULT_USAGE });
    expect(checkResultArgs([''])).toStrictEqual({ kind: 'usage', text: CHECK_RESULT_USAGE });
  });

  it('[CHR-09] the result file may have any name in the run folder, and a relative path is refused (exceptional)', async () => {
    const named = await check(
      { 'work-order.json': order(), 'answer.json': resultOf() },
      `${DIR}/answer.json`,
    );
    expect(named.code).toBe(0);
    const relative = await check(
      { 'work-order.json': order(), 'result.json': resultOf() },
      'result.json',
    );
    expect(relative.code).toBe(2);
    expect(relative.lines.join('\n')).toContain('absolute');
    expect(SAMPLE_RUN.length).toBeGreaterThan(0);
  });
});
