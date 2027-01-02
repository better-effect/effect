import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { traceText } from '@better-effect/zf-job-contract';
import { SAMPLE_ISSUE, SAMPLE_RUN, fakeGit } from '@better-effect/zf-testkit';
import { traceComment } from '../src/wip-end.ts';
import type { WipEnd } from '../src/wip-end.ts';

const SHA = '2'.repeat(40);
const FOLDER = `.wip/${SAMPLE_RUN.replaceAll(/[/@]/gu, '-')}`;
const TEXT = 'TRACE worker=a/b/c model=m\nguess in tasks/x.md: one\nself-check: clean';

describe('the reader of a trace note and its writer', () => {
  it('[TRT-04] each form that the writer makes gives the reader the entries of the note (valid)', async () => {
    const kept = { kind: 'kept', sha: SHA, lines: ['wip push failed: x'], whole: false } as const;
    const lines = ['wip file not kept: trace.md (the mask failed)'];
    const ends: readonly WipEnd[] = [
      kept,
      { ...kept, lines, whole: true },
      { kind: 'off' },
      { kind: 'failed', why: 'no network' },
    ];
    for (const end of ends) {
      const body = traceComment({ issue: SAMPLE_ISSUE, runId: SAMPLE_RUN }, end, TEXT);
      const git = fakeGit(
        end === kept ? { files: { [`${SHA}:${FOLDER}/trace.md`]: `${TEXT}\n` } } : {},
      );
      const read = await run(traceText({ git }, { body }));
      expect(read.kind === 'ok' ? read.value : read.kind).toContain('guess in tasks/x.md: one');
    }
  });
});
