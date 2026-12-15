import { describe, expect, it } from '@rstest/core';
import {
  AGENTS,
  EXIT_USAGE,
  pathsIn,
  readsOfLog,
  runTrace,
  TRACE_USAGE,
  traceReport,
} from '../process-docs/src/index.ts';

const TASK = 'ai-sdlc/tasks/run.md';
const WORK = 'ai-sdlc/responsibilities/work/do.md';
const FACT = 'ai-sdlc/common-knowledge/fact.md';
const OTHER = 'ai-sdlc/common-knowledge/other.md';
const DOCS: ReadonlyMap<string, string> = new Map([
  [AGENTS, `# AGENTS.md\n\n- Otherwise: read \`${TASK}\`.\n`],
  [TASK, `# Task: run\n\n1. \`${WORK}\`\n`],
  [WORK, `# Do\n\n- \`${FACT}\`\n`],
  [FACT, '# Fact\n\n- One fact.\n'],
  [OTHER, '# Other\n\n- Another fact.\n'],
]);
const SESSION = 'worker-1';
const readsOf = (paths: readonly string[]): readonly { session: string; path: string }[] =>
  paths.map((named) => ({ session: SESSION, path: named }));

describe('process trace', () => {
  it('[PT-01] a session that follows the links has no read off the path', () => {
    const report = traceReport(DOCS, readsOf([TASK, WORK, FACT]));
    expect(report.sessions).toStrictEqual([
      { session: SESSION, path: [TASK, WORK, FACT], offPath: [], loops: [], loadedLines: 12 },
    ]);
  });

  it('[PT-02] a file that no earlier file named is a read off the path', () => {
    const [trace] = traceReport(DOCS, readsOf([TASK, OTHER, FACT])).sessions;
    expect(trace?.offPath).toStrictEqual([OTHER, FACT]);
  });

  it('[PT-03] a file that one session reads three times is a loop', () => {
    const [trace] = traceReport(DOCS, readsOf([TASK, TASK, TASK])).sessions;
    expect(trace?.loops).toStrictEqual([TASK]);
  });

  it('[PT-04] a live file that no session read is listed, and AGENTS.md is not', () => {
    expect(traceReport(DOCS, readsOf([TASK, WORK])).neverRead).toStrictEqual([FACT, OTHER]);
  });

  it('[PT-05] a path counts only inside the input of a tool call', () => {
    expect(
      pathsIn([
        { name: 'Read', input: { file_path: `/repo/${TASK}` } },
        { type: 'tool_result', content: `\`${FACT}\`` },
        { tool: { arguments: `cat ${WORK}` } },
      ]),
    ).toStrictEqual([TASK, WORK]);
  });

  it('[PT-06] a log line that is not JSON gives no read', () => {
    const log = `not json\n${JSON.stringify({ input: { path: TASK } })}\n`;
    expect(readsOfLog(SESSION, log)).toStrictEqual([{ session: SESSION, path: TASK }]);
  });

  it('[PT-08] a markdown file under packages/ai-sdlc is not a process file', () => {
    expect(
      pathsIn([{ name: 'Read', input: { file_path: '/repo/packages/ai-sdlc/tools/README.md' } }]),
    ).toStrictEqual([]);
  });

  it('[PT-07] a run without a folder prints the usage line', () => {
    expect(runTrace([], '.')).toStrictEqual({ code: EXIT_USAGE, lines: [TRACE_USAGE] });
  });
});
