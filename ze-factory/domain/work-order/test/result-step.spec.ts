import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeFiles, SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { readResult } from '../src/result.ts';
import { withStepName } from '../src/result-schema.ts';

async function readOf(step: unknown) {
  const text = JSON.stringify({ ...sampleResult({}), step });
  const files = fakeFiles().runs;
  valueOf(await run(files.write(SAMPLE_RUN_DIR, 'result.json', text)));
  return run(
    readResult(files, {
      runId: SAMPLE_RUN,
      state: 'green',
      issue: 3562,
      vendor: 'claude',
      runDir: SAMPLE_RUN_DIR,
      allowed: [],
      done: [],
      pickPosted: false,
    }),
  );
}

describe('the step of a result: unit tests generated from this BDD description: Given a result whose step is the path of a responsibility file, When the intake reads it, Then the step is the file name with no folder and no .md (RST-01), and a step that is no file name and a result with no step are still refused by the schema (RST-02, RST-03)', () => {
  it('[RST-01] a path, a name with .md and a plain name give the plain name (valid)', async () => {
    for (const step of [
      'write-the-code',
      'write-the-code.md',
      'ai-sdlc/responsibilities/green/write-the-code.md',
      'responsibilities\\green\\write-the-code',
    ]) {
      expect(withStepName({ step })).toStrictEqual({ step: 'write-the-code' });
      expect(JSON.stringify(await readOf(step))).not.toContain('/step');
    }
  });

  it('[RST-02] a step with other words is refused (invalid)', async () => {
    for (const step of ['Bad Step', 'responsibilities/green/']) {
      expect(JSON.stringify(await readOf(step))).toContain('"path":"/step"');
    }
  });

  it('[RST-03] a value that is no record, or whose step is no text, stays as it is (exceptional)', async () => {
    for (const value of [null, 'x', { step: 3 }, {}]) expect(withStepName(value)).toBe(value);
    expect(JSON.stringify(await readOf(3))).toContain('"path":"/step"');
  });
});
