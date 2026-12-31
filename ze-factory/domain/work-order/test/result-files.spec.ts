import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { fakeFiles, SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';
import { readResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import { BODY_MAX, RESULT_FILE_MAX, refusalText } from '../src/result-files.ts';

const DIR = SAMPLE_RUN_DIR;
const GREEN = ['push', 'comment', 'swap-state-label', 'add-label', 'file-issue'] as const;

function contextOf(): Omit<ResultContext, 'facts'> {
  return {
    runId: SAMPLE_RUN,
    state: 'green',
    issue: 3562,
    vendor: 'claude',
    runDir: DIR,
    allowed: GREEN,
    done: [],
    pickPosted: false,
  };
}

function resultText(): string {
  return JSON.stringify(
    sampleResult({
      outcome: 'completed',
      releaseReason: 'done',
      effects: [
        { kind: 'comment', on: 'issue', marker: 'implementation-ready', bodyFile: 'bodies/0.md' },
      ],
    }),
  );
}

describe('safe reads of the run folder: unit tests generated from this BDD description: Given a result file and body files in the run folder, When the runner reads them, Then a body that is a link is refused with the text that tells the model what to write (SFR-01), a result file that is a FIFO is an invalid read that never blocks (SFR-02), a body above the cap is refused with its cap (SFR-03), and a regular body inside the cap passes (SFR-04)', () => {
  it('[SFR-01] a body file that is a link is refused with the link text (invalid)', async () => {
    const files = fakeFiles({ special: { [`${DIR}/bodies/0.md`]: 'link' } });
    await run(files.runs.write(DIR, 'result.json', resultText()));
    await run(files.runs.write(DIR, 'bodies/0.md', 'text'));
    const read = await run(readResult(files.runs, contextOf()));
    expect(read).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'invalid',
        problems: [
          {
            path: '/effects/0/bodyFile',
            message: 'bodies/0.md is a link: write a regular file in the run folder',
          },
        ],
      },
    });
  });

  it('[SFR-02] a result.json that is a FIFO is an invalid read with the empty pointer and no hang (exceptional)', async () => {
    const files = fakeFiles({ special: { [`${DIR}/result.json`]: 'fifo' } });
    await run(files.runs.write(DIR, 'result.json', resultText()));
    const read = await run(readResult(files.runs, contextOf()));
    expect(read).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'invalid',
        problems: [{ path: '', message: 'result.json is not a regular file' }],
      },
    });
  });

  it('[SFR-03] a body above the cap is refused with its cap and a result above its cap is refused (invalid)', async () => {
    const files = fakeFiles();
    await run(files.runs.write(DIR, 'result.json', resultText()));
    await run(files.runs.write(DIR, 'bodies/0.md', 'x'.repeat(BODY_MAX + 1)));
    const read = await run(readResult(files.runs, contextOf()));
    expect(read).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'invalid',
        problems: [
          {
            path: '/effects/0/bodyFile',
            message: `bodies/0.md holds more than ${String(BODY_MAX)} bytes`,
          },
        ],
      },
    });
    const huge = fakeFiles();
    await run(huge.runs.write(DIR, 'result.json', 'x'.repeat(RESULT_FILE_MAX + 1)));
    const refused = await run(readResult(huge.runs, contextOf()));
    expect(refused).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'invalid',
        problems: [
          { path: '', message: `result.json holds more than ${String(RESULT_FILE_MAX)} bytes` },
        ],
      },
    });
  });

  it('[SFR-04] a regular body inside the cap passes, and the refusal text of a path outside names the run folder (valid)', async () => {
    const files = fakeFiles();
    await run(files.runs.write(DIR, 'result.json', resultText()));
    await run(files.runs.write(DIR, 'bodies/0.md', 'a body'));
    const read = await run(readResult(files.runs, contextOf()));
    expect(read.kind).toBe('ok');
    expect(read.kind === 'ok' ? read.value.kind : '').toBe('ok');
    expect(refusalText('../x.md', 'outside', BODY_MAX)).toBe('../x.md is outside the run folder');
  });
});
