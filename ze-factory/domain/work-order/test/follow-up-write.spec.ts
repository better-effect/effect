import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { runFilesOf } from '@better-effect/zf-state';
import { fakeFiles, SAMPLE_RUN_DIR, sampleOrder, sampleRun } from '@better-effect/zf-testkit';
import { writeRoundFollowUp } from '../src/follow-up-write.ts';

async function written(
  input: Parameters<typeof writeRoundFollowUp>[3],
  head?: string,
): Promise<{ readonly kind: string; readonly text: string }> {
  const files = fakeFiles({});
  const record = sampleRun({
    gateRounds: 1,
    runDir: SAMPLE_RUN_DIR,
    ...(head === undefined ? {} : { proposal: { base: 'b', head, digest: 'd', verified: false } }),
  });
  const result = await run(
    writeRoundFollowUp(runFilesOf(files.runs), sampleOrder(), record, input),
  );
  return {
    kind: result.kind === 'ok' ? result.value.kind : result.kind,
    text: Object.values(files.runFiles()).join('\n---\n'),
  };
}

describe('the round follow-up writer: unit tests generated from this BDD description: Given the input of a gate or of a refused result, When the writer writes the follow-up, Then a gate follow-up names the gate and its findings and a refused one has the kind refused (FUW-01), and a gate follow-up with no findings uses its lines as one finding (FUW-02)', () => {
  it('[FUW-01] a gate follow-up names the gate and the findings, and a refused one has the kind refused (valid, invalid)', async () => {
    const gate = await written({
      kind: 'gate',
      lines: ['ignored'],
      files: [],
      effectsDone: 0,
      gate: {
        name: 'clean-room',
        findings: [{ what: 'found 3 shared lines', logs: ['/c.log'], exit: undefined }],
      },
    });
    expect(gate.kind).toBe('gate');
    expect(gate.text).toContain('The gate `clean-room` failed after your result (round 1 of');
    expect(gate.text).toContain('- found 3 shared lines. Logs: `/c.log`.');
    const refused = await written({
      kind: 'refused',
      lines: ['effect 1 was refused: no body.'],
      files: [],
      effectsDone: 1,
    });
    expect(refused.kind).toBe('refused');
    expect(refused.text).toContain('Your result was refused: effect 1 was refused: no body.');
    expect(refused.text).not.toContain('failed after your result');
  });

  it('[FUW-02] a gate follow-up with no findings uses the lines as one finding with the paths of the files as logs (exceptional)', async () => {
    const gate = await written({
      kind: 'gate',
      lines: ['The gate lint failed: x'],
      files: [{ name: 'log-0', path: '/l.log', what: 'the log' }],
      effectsDone: 0,
    });
    expect(gate.text).toContain('- The gate lint failed: x. Logs: `/l.log`.');
  });
  it('[FUW-03] a gate follow-up of a run whose change the director committed names the new head as the base of the next change, and a run with no such commit has no such line (valid, invalid)', async () => {
    const input = { kind: 'gate' as const, lines: ['x'], files: [], effectsDone: 0 };
    const committed = await written(input, 'c'.repeat(40));
    expect(committed.text).toContain(
      `The head of the worktree is now \`${'c'.repeat(40)}\`: use it as \`base\` of the next \`change\`.`,
    );
    expect((await written(input)).text).not.toContain('The head of the worktree is now');
  });
});
