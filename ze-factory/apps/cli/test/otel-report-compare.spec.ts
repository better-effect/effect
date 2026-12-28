import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  branchFiles,
  compareReads,
  comparisonLines,
  comparisonSummary,
  DEFAULT_LIMITS,
  entryTaskOf,
  expectedPath,
  fileCounts,
  hasDeviation,
  nextFiles,
  sharedFiles,
  parseOptions,
  stepFiles,
  textOf,
} from '@better-effect/tools-otel-report';
import type {
  Options,
  PathNode,
  ProcessFileRead,
  SessionTelemetry,
} from '@better-effect/tools-otel-report';
import { placesOf, readProcessDocs } from '@better-effect/tools-process-docs';
import { reportOf } from './support/otel-report-ops.ts';
import { OTEL_ENTRIES as ENTRIES } from '@better-effect/zf-registry';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const NANOS = 1_000_000n;
const WINDOW = 240 * MINUTE;

const LAYOUT = Object.freeze({ folder: 'ai-sdlc', entry: 'AGENTS.md' });
const LAYOUT_ARGS: readonly string[] = [
  '--process-folder',
  LAYOUT.folder,
  '--process-entry',
  LAYOUT.entry,
];
const PLACES = placesOf(LAYOUT);
const AGENTS = LAYOUT.entry;
const WORK = 'ai-sdlc/tasks/work.md';
const WATCH = 'ai-sdlc/tasks/watch.md';
const INNER = 'ai-sdlc/tasks/inner.md';
const UPDATE = 'ai-sdlc/responsibilities/work/update.md';
const CLAIM = 'ai-sdlc/responsibilities/work/claim.md';
const RELEASE = 'ai-sdlc/responsibilities/work/release.md';
const LOOK = 'ai-sdlc/responsibilities/watch/look.md';
const ROUTE = 'ai-sdlc/routes/by-state.md';
const RED = 'ai-sdlc/responsibilities/red/write-tests.md';
const REVIEW = 'ai-sdlc/responsibilities/review/review.md';
const GREEN = 'ai-sdlc/responsibilities/green/implement.md';
const CHECK = 'ai-sdlc/responsibilities/green/check.md';
const LIMITS = 'ai-sdlc/common-knowledge/limits.md';
const MARKERS = 'ai-sdlc/common-knowledge/markers.md';
const TRACKER = 'ai-sdlc/setup/tracker.md';
const CODES = 'ai-sdlc/common-knowledge/codes.md';

function responsibility(title: string, more = ''): string {
  return `# ${title}\n\n<when>\n\n- Always.\n\n</when>\n\n<do>\n\n- Do it.\n\n</do>\n\n<then>\n\n- Go back to your task.\n${more}\n</then>\n`;
}

const TREE: Readonly<Record<string, string>> = {
  [AGENTS]: `# AGENTS.md\n\nResolve a code as \`${CODES}\` says.\n\n<switch>\n\n- When the prompt asks you to work: read \`${WORK}\`.\n- Otherwise: read \`${WATCH}\`.\n\n</switch>\n`,
  [WORK]: `# Task: work\n\n<steps>\n\n1. \`${UPDATE}\`\n2. \`${CLAIM}\`\n3. \`${ROUTE}\`\n4. \`${RELEASE}\`\n5. End the run.\n\n</steps>\n`,
  [WATCH]: `# Task: watch\n\n<steps>\n\n1. \`${UPDATE}\`\n2. \`${LOOK}\`\n\n</steps>\n`,
  [INNER]: `# Task: inner\n\n<steps>\n\n1. \`${GREEN}\`\n2. \`${CHECK}\`\n\n</steps>\n`,
  [ROUTE]: `# Route: by state\n\nRoute by the marker: \`${MARKERS}\`.\n\n<switch>\n\n- When the issue waits: go back to your task.\n- When the issue is in red (\`${MARKERS}\`): read \`${RED}\`.\n- When the issue is in review: read \`${REVIEW}\`.\n- When the claim is stale: read \`${RELEASE}\`.\n- When the plan has a gap: do the last step of \`${CHECK}\`, then go back to your task.\n- Otherwise: read \`${INNER}\`.\n\n</switch>\n`,
  [UPDATE]: responsibility('Update your copy'),
  [CLAIM]: `${responsibility('Claim an item')}\n<knowledge>\n\n- \`${LIMITS}\`\n\n</knowledge>\n`,
  [RELEASE]: responsibility('Release a claim'),
  [LOOK]: responsibility('Look at the team'),
  [RED]: responsibility('Write the tests', `- Next: \`${INNER}\`.\n`),
  [REVIEW]: responsibility('Review'),
  [GREEN]: responsibility('Implement'),
  [CHECK]: responsibility('Check'),
  [LIMITS]: `# Limits\n\n- \`lease\`: 30 minutes.\n\n<setup>\n\n- \`${TRACKER}\`\n\n</setup>\n`,
  [MARKERS]: '# Markers\n\n- `claim`: a claim.\n',
  [CODES]: '# Codes\n\n- A code is a tag around an id.\n',
  [TRACKER]: '# Setup: the tracker\n\n<actions>\n\n- `list`: `gh issue list`\n\n</actions>\n',
};

function reads(...entries: readonly string[]): readonly ProcessFileRead[] {
  return entries.map((entry, index) => {
    const shell = entry.startsWith('shell ');
    return {
      time: NOW - 30 * MINUTE + index * 1000,
      path: shell ? entry.slice('shell '.length) : entry,
      how: shell ? 'shell' : 'read',
    };
  });
}

function session(more: Partial<SessionTelemetry>): SessionTelemetry {
  return {
    key: { harness: 'claude', sessionID: 'session-1' },
    slot: 'worker-13',
    brief: 'you are worker worker-13',
    model: 'm',
    firstEventAt: NOW - 30 * MINUTE,
    lastEventAt: NOW - MINUTE,
    state: { kind: 'idle', since: NOW - MINUTE },
    verdict: { kind: 'ok' },
    counts: {
      modelCalls: 1,
      toolCalls: 1,
      apiErrors: 0,
      tokensIn: 1,
      tokensCached: 0,
      tokensOut: 1,
      cost: 0,
      unpriced: [],
    },
    slow: { model: 0, tools: 0, firstToken: 0, slowestTools: [] },
    reads: [],
    ...more,
  };
}

describe('otel-report compare', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'otel-report-compare-'));
    for (const [file, text] of Object.entries(TREE)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function compared(...entries: readonly string[]): ReturnType<typeof compareReads> {
    const docs = readProcessDocs(root, LAYOUT);
    expect(docs.kind).toBe('ok');
    return compareReads(docs.kind === 'ok' ? docs.value : new Map(), reads(...entries), PLACES);
  }

  it('[OTC-01] builds the expected path from the steps of a task, the branches of a route, the next files of a step and the steps of a nested task', () => {
    const docs = readProcessDocs(root, LAYOUT);
    expect(docs.kind).toBe('ok');
    if (docs.kind !== 'ok') return;
    const expected = expectedPath(docs.value, WORK, PLACES);
    expect(expected).toBeDefined();
    if (expected === undefined) return;
    const node = (file: string): PathNode | undefined => expected.nodes.get(file);
    expect(expected.entry).toBe(WORK);
    expect(node(WORK)).toEqual({
      file: WORK,
      kind: 'task',
      children: [UPDATE, CLAIM, ROUTE, RELEASE],
    });
    expect(node(ROUTE)).toEqual({
      file: ROUTE,
      kind: 'route',
      children: [RED, REVIEW, RELEASE, INNER],
    });
    expect(node(RED)).toEqual({ file: RED, kind: 'step', children: [INNER] });
    expect(node(INNER)).toEqual({ file: INNER, kind: 'task', children: [GREEN, CHECK] });
    expect(node(UPDATE)).toEqual({ file: UPDATE, kind: 'step', children: [] });
    expect([LIMITS, TRACKER, LOOK].map((file) => expected.allowed.has(file))).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('[OTC-14] an unknown task has no expected path; the steps, the branches and the next files are read from the tags', () => {
    const docs = readProcessDocs(root, LAYOUT);
    expect(docs.kind).toBe('ok');
    if (docs.kind !== 'ok') return;
    expect(expectedPath(docs.value, 'ai-sdlc/tasks/none.md', PLACES)).toBeUndefined();
    expect(stepFiles(TREE[WORK] ?? '', PLACES)).toHaveLength(4);
    expect(branchFiles(TREE[ROUTE] ?? '', PLACES)).toEqual([RED, REVIEW, RELEASE, INNER]);
    expect(nextFiles(TREE[RED] ?? '', PLACES)).toEqual([INNER]);
    expect(nextFiles(TREE[UPDATE] ?? '', PLACES)).toEqual([]);
  });

  it('[OTC-15] a branch that the next files of another read branch lead to is not a second branch, and its steps count', () => {
    const chained = compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, RED, INNER, GREEN, CHECK, RELEASE);
    expect(chained.twoBranches).toEqual([]);
    expect(chained.skipped).toEqual([]);
    const short = compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, RED, INNER, CHECK, RELEASE);
    expect(short.skipped).toEqual([GREEN]);
    const direct = compared(AGENTS, WORK, UPDATE, CLAIM, RED, GREEN, CHECK);
    expect(direct.skipped).toEqual([ROUTE]);
    expect(direct.reachedSteps).toBe(3);
  });

  it('[OTC-16] a file that AGENTS.md names outside its switch is on every path; a task of another switch line is not', () => {
    const docs = readProcessDocs(root, LAYOUT);
    expect(docs.kind).toBe('ok');
    if (docs.kind !== 'ok') return;
    expect(sharedFiles(docs.value, PLACES)).toEqual([CODES]);
    const found = compared(AGENTS, CODES, WORK, UPDATE, WATCH);
    expect(found.offPath).toEqual([WATCH]);
  });

  it('[OTC-17] a branch that is also a step of a task is not a second branch', () => {
    const found = compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, REVIEW, RELEASE);
    expect(found.twoBranches).toEqual([]);
    expect(found.skipped).toEqual([]);
  });

  it('[OTC-02] a session that follows its path has no deviation', () => {
    const found = compared(
      AGENTS,
      WORK,
      UPDATE,
      CLAIM,
      LIMITS,
      TRACKER,
      ROUTE,
      MARKERS,
      INNER,
      GREEN,
      CHECK,
      RELEASE,
    );
    expect(found).toEqual({
      entry: WORK,
      agentsRead: true,
      steps: 4,
      reachedSteps: 4,
      skipped: [],
      twoBranches: [],
      offPath: [],
      outOfOrder: [],
    });
    expect(hasDeviation(found)).toBe(false);
    expect(comparisonLines(found, AGENTS)).toEqual([
      `  compare: entry ${WORK}, reached step 4 of 4`,
      '    follows the path',
    ]);
  });

  it('[OTC-03] a step that was not read before a later step is skipped; a step after the last one reached is not', () => {
    const found = compared(AGENTS, WORK, UPDATE, ROUTE, RED);
    expect(found.skipped).toEqual([CLAIM]);
    expect(found.reachedSteps).toBe(3);
    expect(hasDeviation(found)).toBe(true);
    expect(comparisonLines(found, AGENTS)).toContain(`    skipped: ${CLAIM}`);
    expect(compared(AGENTS, WORK, UPDATE).skipped).toEqual([]);
  });

  it('[OTC-04] a step of a nested task that was not read is skipped, and a route that was not read is skipped', () => {
    expect(compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, INNER, CHECK, RELEASE).skipped).toEqual([
      GREEN,
    ]);
    expect(compared(AGENTS, WORK, UPDATE, CLAIM, REVIEW, RELEASE).skipped).toEqual([ROUTE]);
  });

  it('[OTC-05] two branches of one switch after one read of the route are named; a branch after each read of the route is not', () => {
    const found = compared(
      AGENTS,
      WORK,
      UPDATE,
      CLAIM,
      ROUTE,
      REVIEW,
      INNER,
      GREEN,
      CHECK,
      RELEASE,
    );
    expect(found.twoBranches).toEqual([{ route: ROUTE, branches: [REVIEW, INNER] }]);
    expect(comparisonLines(found, AGENTS)).toContain(
      `    two branches of ${ROUTE}: ${REVIEW}, ${INNER}`,
    );
    const twice = compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, REVIEW, ROUTE, INNER, GREEN, CHECK);
    expect(twice.twoBranches).toEqual([]);
    expect(compared(AGENTS, WORK, UPDATE, CLAIM, ROUTE, RELEASE).skipped).toEqual([]);
  });

  it('[OTC-06] a file that no step on the path names is off the path; a knowledge or setup file of a step is not', () => {
    const found = compared(
      AGENTS,
      WORK,
      UPDATE,
      LOOK,
      CLAIM,
      LIMITS,
      TRACKER,
      'ai-sdlc/tasks/gone.md',
    );
    expect(found.offPath).toEqual([LOOK, 'ai-sdlc/tasks/gone.md']);
    expect(comparisonLines(found, AGENTS)).toContain(`    off the path: ${LOOK}`);
  });

  it('[OTC-07] a read out of the order of the steps is named; a shell read is never out of order', () => {
    const found = compared(AGENTS, WORK, CLAIM, UPDATE, ROUTE, RED, RELEASE);
    expect(found.outOfOrder).toEqual([{ file: CLAIM, before: UPDATE }]);
    expect(comparisonLines(found, AGENTS)).toContain(`    out of order: ${CLAIM} before ${UPDATE}`);
    const shell = compared(
      AGENTS,
      WORK,
      `shell ${CLAIM}`,
      UPDATE,
      `shell ${ROUTE}`,
      `shell ${RED}`,
      RELEASE,
    );
    expect(shell.outOfOrder).toEqual([]);
    expect(shell.skipped).toEqual([]);
  });

  it('[OTC-08] a session that read no task file has no entry and no deviation', () => {
    const none = compared(LIMITS, TRACKER);
    expect(none).toMatchObject({ entry: undefined, agentsRead: false, skipped: [], offPath: [] });
    expect(hasDeviation(none)).toBe(false);
    expect(comparisonLines(none, AGENTS)).toEqual([
      '  compare: no entry (the session read no task file of this process)',
    ]);
    expect(compared().entry).toBeUndefined();
    expect(comparisonLines(undefined, AGENTS)).toEqual([]);
  });

  it('[OTC-5295-1] a job task in the docs folder of its package is the first task read, and its steps are on the path (valid)', () => {
    const task = 'work/jobs/heal/docs/task.md';
    const step = 'work/jobs/heal/docs/find.md';
    const places = placesOf({ ...LAYOUT, jobs: 'work/jobs' });
    const docs = new Map([
      [AGENTS, `# A\n\n<switch>\n\n- Otherwise: read \`${task}\`.\n\n</switch>\n`],
      [task, `# Task: heal\n\n<steps>\n\n1. \`${step}\`\n\n</steps>\n`],
      [step, responsibility('Find')],
    ]);
    expect(entryTaskOf(reads(AGENTS, task, step), places)).toBe(task);
    expect(expectedPath(docs, task, places)?.nodes.get(task)).toStrictEqual({
      file: task,
      kind: 'task',
      children: [step],
    });
    expect(branchFiles(docs.get(AGENTS) ?? '', places)).toStrictEqual([task]);
    const layoutWith = (folder: string) =>
      parseOptions([...LAYOUT_ARGS, '--jobs-folder', folder], {})?.layout;
    expect(layoutWith('work/jobs')).toStrictEqual({ ...LAYOUT, jobs: 'work/jobs' });
    expect(layoutWith('')).toBeUndefined();
  });

  it('[OTC-09] the entry is the first task read after AGENTS.md; without AGENTS.md the first task read, and the line says so', () => {
    expect(entryTaskOf(reads(WATCH, AGENTS, WORK), PLACES)).toBe(WORK);
    expect(entryTaskOf(reads(WATCH, UPDATE), PLACES)).toBe(WATCH);
    expect(entryTaskOf(reads(UPDATE), PLACES)).toBeUndefined();
    const found = compared(WATCH, UPDATE, LOOK);
    expect(found).toMatchObject({ entry: WATCH, agentsRead: false, skipped: [], offPath: [] });
    expect(comparisonLines(found, AGENTS)[0]).toBe(
      `  compare: entry ${WATCH}, reached step 2 of 2, AGENTS.md not read`,
    );
    expect(compared(AGENTS, 'ai-sdlc/tasks/gone.md', UPDATE)).toMatchObject({
      entry: undefined,
      offPath: ['ai-sdlc/tasks/gone.md'],
    });
  });

  it('[OTC-10] counts for each file how many sessions skipped it or read it off the path', () => {
    const first = session({ compare: compared(AGENTS, WORK, UPDATE, ROUTE, RED, LOOK) });
    const second = session({ compare: compared(AGENTS, WORK, UPDATE, ROUTE, INNER, GREEN) });
    const third = session({ compare: compared(LIMITS) });
    expect(fileCounts([first, second, third, session({})])).toEqual([
      { file: CLAIM, skipped: 2, offPath: 0 },
      { file: LOOK, skipped: 0, offPath: 1 },
    ]);
    expect(comparisonSummary([first, second, third])).toEqual([
      'compare: 2 sessions with an entry task, 2 with a deviation',
      `  skipped 2  off-path 0  ${CLAIM}`,
      `  skipped 0  off-path 1  ${LOOK}`,
    ]);
  });

  describe('the report', () => {
    let directory = '';

    beforeEach(() => {
      directory = mkdtempSync(path.join(tmpdir(), 'otel-report-compare-logs-'));
      const attributes = (values: Readonly<Record<string, string>>): readonly unknown[] =>
        Object.entries(values).map(([key, value]) => ({ key, value: { stringValue: value } }));
      const record = (minutesAgo: number, values: Readonly<Record<string, string>>): unknown => ({
        timeUnixNano: String(BigInt(NOW - minutesAgo * MINUTE) * NANOS),
        attributes: attributes({ 'session.id': 'session-1', ...values }),
      });
      const read = (minutesAgo: number, id: string, file: string): unknown =>
        record(minutesAgo, {
          'event.name': 'tool_result',
          tool_name: 'Read',
          tool_use_id: id,
          success: 'true',
          duration_ms: '10',
          tool_input: JSON.stringify({ file_path: `/repo/${file}` }),
        });
      const line = JSON.stringify({
        resourceLogs: [
          {
            resource: { attributes: attributes({ 'service.name': 'claude-code' }) },
            scopeLogs: [
              {
                logRecords: [
                  record(20, { 'event.name': 'user_prompt', prompt: 'you are worker worker-13' }),
                  read(19, 't1', AGENTS),
                  read(18, 't2', WORK),
                  read(17, 't3', UPDATE),
                  read(16, 't4', ROUTE),
                  read(15, 't5', RED),
                  record(14, { 'event.name': 'assistant_response' }),
                ],
              },
            ],
          },
        ],
      });
      writeFileSync(path.join(directory, 'logs.jsonl'), `${line}\n`);
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    function options(more: Partial<Options> = {}): Options {
      return {
        directory,
        window: WINDOW,
        limits: DEFAULT_LIMITS,
        slot: undefined,
        session: undefined,
        all: false,
        json: false,
        layout: LAYOUT,
        ...more,
      };
    }

    it('[OTC-11] without --compare the report and its text hold no compare', async () => {
      const result = await reportOf(options(), NOW);
      expect(result.kind).toBe('ok');
      if (result.kind !== 'ok') return;
      expect(result.value.sessions[0]?.compare).toBeUndefined();
      expect(textOf(ENTRIES, result.value, options())).not.toContain('compare');
      expect(textOf(ENTRIES, result.value, options({ slot: 'worker-13' }))).not.toContain(
        'compare',
      );
      expect(parseOptions(LAYOUT_ARGS, {})).not.toHaveProperty('compare');
    });

    it('[OTC-12] with --compare the detail of a slot, the table and the JSON hold the compare', async () => {
      const parsed = parseOptions([...LAYOUT_ARGS, '--compare', '--process', root], {});
      expect(parsed).toMatchObject({ compare: true, processRoot: root });
      const chosen = options({ compare: true, processRoot: root });
      const result = await reportOf(chosen, NOW);
      expect(result.kind).toBe('ok');
      if (result.kind !== 'ok') return;
      expect(result.value.sessions[0]?.compare).toMatchObject({ entry: WORK, skipped: [CLAIM] });
      const detail = textOf(ENTRIES, result.value, { ...chosen, slot: 'worker-13' });
      expect(detail).toContain(`  compare: entry ${WORK}, reached step 3 of 4`);
      expect(detail).toContain(`    skipped: ${CLAIM}`);
      const table = textOf(ENTRIES, result.value, chosen);
      expect(table).toContain('compare: 1 sessions with an entry task, 1 with a deviation');
      expect(table).toContain(`  skipped 1  off-path 0  ${CLAIM}`);
      expect(textOf(ENTRIES, result.value, { ...chosen, all: true })).toContain(
        'compare: 1 sessions',
      );
      const json: unknown = JSON.parse(textOf(ENTRIES, result.value, { ...chosen, json: true }));
      expect(json).toMatchObject({ sessions: [{ compare: { entry: WORK, skipped: [CLAIM] } }] });
    });

    it('[OTC-13] a process folder that cannot be read gives one line and no compare', async () => {
      const chosen = options({ compare: true, processRoot: path.join(root, 'none') });
      const result = await reportOf(chosen, NOW);
      expect(result.kind).toBe('ok');
      if (result.kind !== 'ok') return;
      expect(result.value.sessions[0]?.compare).toBeUndefined();
      const line = `compare: the process files cannot be read under ${path.join(root, 'none')}`;
      expect(textOf(ENTRIES, result.value, chosen)).toContain(line);
      expect(textOf(ENTRIES, result.value, { ...chosen, slot: 'worker-13' })).toContain(line);
    });
  });
});
