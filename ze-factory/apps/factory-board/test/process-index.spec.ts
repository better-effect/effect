import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { placesOf } from '@better-effect/tools-process-docs';
import { afterAll, expect, it } from '@rstest/core';
import { processIndex } from '../src/airlocks/process-index.ts';
import { entriesOf } from '../src/model/process-index.ts';

const TASK = 'work/jobs/heal/docs/task.md';
const STEP = 'work/jobs/heal/docs/find.md';
const SIGNS = 'work/jobs/heal/docs/knowledge/signs.md';
const ROOT = mkdtempSync(path.join(tmpdir(), 'process-index-'));

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

it('[FBPI-01] the task and the steps in the docs folder of a job package are in the index with their category, and a knowledge page is not (valid, near miss)', () => {
  const docs = new Map([
    ['GUIDE.md', `# G\n\n<switch>\n\n- Otherwise: read \`${TASK}\`.\n\n</switch>\n`],
    [TASK, `# Task: heal the process\n\n<steps>\n\n1. \`${STEP}\`\n\n</steps>\n`],
    [STEP, '# Find a sign\n\n<do>\n\n- Look.\n\n</do>\n'],
    [SIGNS, '# Signs\n'],
  ]);
  const places = placesOf({ folder: 'handbook', entry: 'GUIDE.md', jobs: 'work/jobs' });
  const found = entriesOf(docs, places).map((each) => [each.file, each.category, each.title]);
  expect(found).toStrictEqual([
    ['GUIDE.md', 'Entry', 'Route an incoming request'],
    [TASK, 'Task', 'Heal the process'],
    [STEP, 'Responsibility', 'Find a sign'],
  ]);
});

it('[FBPI-02] the index of a checkout holds a job task of the folder of the jobs that the config of the repository names (valid)', () => {
  const task = 'ze-factory/jobs/heal/docs/task.md';
  const files = new Map([
    ['AGENTS.md', `# A\n\n<switch>\n\n- Otherwise: read \`${task}\`.\n\n</switch>\n`],
    [task, '# Task: heal\n\n<steps>\n\n1. Look.\n\n</steps>\n'],
  ]);
  for (const [file, text] of files) {
    mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    writeFileSync(path.join(ROOT, file), text);
  }
  const found = processIndex(ROOT);
  expect(
    found.kind === 'ok' ? found.value.map((each) => [each.file, each.category]) : found.kind,
  ).toStrictEqual([
    ['AGENTS.md', 'Entry'],
    [task, 'Task'],
  ]);
});
