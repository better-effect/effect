import { describe, expect, it } from '@rstest/core';
import {
  EXIT_USAGE,
  pathsIn,
  placesOf,
  processPathsIn,
  readsOfLog,
  runTrace,
  TRACE_USAGE,
  traceReport,
} from '../process-docs/src/index.ts';

const ENTRY = 'GUIDE.md';
const LAYOUT = Object.freeze({ folder: 'handbook', entry: ENTRY });
const PLACES = placesOf(LAYOUT);
const TASK = 'handbook/tasks/run.md';
const WORK = 'handbook/responsibilities/work/do.md';
const FACT = 'handbook/common-knowledge/fact.md';
const OTHER = 'handbook/common-knowledge/other.md';
const DOCS: ReadonlyMap<string, string> = new Map([
  [ENTRY, `# ${ENTRY}\n\n- Otherwise: read \`${TASK}\`.\n`],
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
    const report = traceReport(DOCS, readsOf([TASK, WORK, FACT]), PLACES);
    expect(report.sessions).toStrictEqual([
      { session: SESSION, path: [TASK, WORK, FACT], offPath: [], loops: [], loadedLines: 12 },
    ]);
  });

  it('[PT-02] a file that no earlier file named is a read off the path', () => {
    const [trace] = traceReport(DOCS, readsOf([TASK, OTHER, FACT]), PLACES).sessions;
    expect(trace?.offPath).toStrictEqual([OTHER, FACT]);
  });

  it('[PT-03] a file that one session reads three times is a loop', () => {
    const [trace] = traceReport(DOCS, readsOf([TASK, TASK, TASK]), PLACES).sessions;
    expect(trace?.loops).toStrictEqual([TASK]);
  });

  it('[PT-04] a live file that no session read is listed, and the entry file is not', () => {
    expect(traceReport(DOCS, readsOf([TASK, WORK]), PLACES).neverRead).toStrictEqual([FACT, OTHER]);
  });

  it('[PT-05] a path counts only inside the input of a tool call', () => {
    expect(
      pathsIn(
        [
          { name: 'Read', input: { file_path: `/repo/${TASK}` } },
          { type: 'tool_result', content: `\`${FACT}\`` },
          { tool: { arguments: `cat ${WORK}` } },
        ],
        LAYOUT,
      ),
    ).toStrictEqual([TASK, WORK]);
  });

  it('[PT-06] a log line that is not JSON gives no read', () => {
    const log = `not json\n${JSON.stringify({ input: { path: TASK } })}\n`;
    expect(readsOfLog(SESSION, log, LAYOUT)).toStrictEqual([{ session: SESSION, path: TASK }]);
  });

  it('[PT-08] a markdown file under a folder of the same name inside a relative path is not a process file', () => {
    expect(
      pathsIn(
        [{ name: 'Bash', input: { command: 'cat vendor/handbook/tools/README.md' } }],
        LAYOUT,
      ),
    ).toStrictEqual([]);
  });

  it('[PT-09] the folder and the entry count at the start of a relative path, after ./ steps, after an escape, and inside an absolute path', () => {
    const text = `cat ${TASK} ./${FACT} "~/x/${ENTRY}" a\\n${WORK} /repo/${OTHER} sub/${ENTRY} MY-${ENTRY}`;
    expect(processPathsIn(text, LAYOUT)).toStrictEqual([TASK, FACT, ENTRY, WORK, OTHER]);
  });

  it('[PT-07] a run without the layout or a folder prints the usage line', () => {
    const usage = { code: EXIT_USAGE, lines: [TRACE_USAGE] };
    expect(runTrace([], '.')).toStrictEqual(usage);
    expect(runTrace(['--folder', 'handbook', '--entry', ENTRY], '.')).toStrictEqual(usage);
    expect(runTrace(['logs'], '.')).toStrictEqual(usage);
  });
});
