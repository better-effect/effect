import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { coreProgram } from '../support/core-program.ts';
import { messagesOf, rowOf } from '../../src/catalogue.ts';
import { ID, MESSAGE_ID, FIX_MARK, lines } from '../support/io-outside-op-cases.ts';

function exampleSpans(fix: string): readonly string[] {
  return [...fix.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

describe('[no-io-outside-op] message and row', () => {
  it('[IOO-01] the message is the what, then Fix, then the op form that names the edge start', () => {
    const text = messagesOf(ID)[MESSAGE_ID] ?? '';
    expect(text).toBe(
      "The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`. Fix: make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)",
    );
    expect(text).toContain(FIX_MARK);
  });

  it('[IOO-13] the op form of the fix example compiles once its placeholders hold names', () => {
    const text = messagesOf(ID)[MESSAGE_ID] ?? '';
    const fix = text.slice(text.indexOf(FIX_MARK) + FIX_MARK.length);
    const spans = exampleSpans(fix);
    const form = spans.find((span) => span.startsWith('op('));
    const start = spans.find((span) => span.startsWith('run('));
    expect(form, 'the fix has an op form').toBeDefined();
    expect(start, 'the fix has a run call').toBeDefined();
    const opCode = (form ?? '')
      .replaceAll('<name>', 'load')
      .replaceAll('{{call}}', 'readText(signal)')
      .replaceAll('…', '');
    const runCode = (start ?? '').replaceAll('<op>', 'load');
    const { program, file } = coreProgram(
      lines(
        "import { op, run } from '@better-effect/core';",
        'declare function readText(signal: AbortSignal): Promise<string>;',
        `export const load = ${opCode};`,
        `export const started = ${runCode};`,
      ),
    );
    const problems = [
      ...program.getSyntacticDiagnostics(file),
      ...program.getSemanticDiagnostics(file),
    ];
    const texts = problems.map((problem) =>
      ts.flattenDiagnosticMessageText(problem.messageText, ' '),
    );
    expect(texts).toStrictEqual([]);
  });

  it('[IOO-10] the row is repo-only: no preset, the oxlint host and no compiler flag', () => {
    const row = rowOf(ID);
    expect(row).toMatchObject({
      id: ID,
      kind: 'enforce',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      engine: 'L1',
      presets: [],
      host: ['oxlint'],
      status: 'built',
      docRow: 'D1 DL-484 and #3123',
    });
    expect(row?.requires).toBeUndefined();
  });
});
