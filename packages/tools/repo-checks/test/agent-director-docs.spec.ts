import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  limitsOf,
  markerTextsOf,
  routeDocProblems,
  parseTransitions,
  stagesOf,
  allowedEffectsOf,
  notWorkerRows,
  markerKeyOf,
  markerPrefixesOf,
} from '@better-effect/zf-process-rules';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import { REQUIRED_INPUTS, ROUTE_LINES } from '@better-effect/zf-work-order';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ROUTES = 'ai-sdlc/routes';
const MARKERS = 'ai-sdlc/common-knowledge/tracker/markers.md';
const LIMITS = 'ai-sdlc/common-knowledge/limits.md';
const INPUTS = 'ai-sdlc/common-knowledge/tracker/inputs-before-execution.md';
const RESPONSIBILITIES = 'ai-sdlc/responsibilities';
const TABLES: readonly string[] = [
  'ai-sdlc/common-knowledge/states/transition-table.md',
  'ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md',
];
const CONDITIONAL_EFFECTS: Readonly<Record<string, readonly string[]>> = {
  decide: ['push', 'edit-issue-body'],
};
const ROUTE_FILES = [
  'by-state',
  'in-plan',
  'in-plan-review',
  'in-code-review',
  'in-merge',
] as const;

function read(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function effectsNeededBy(to: string, state: string): readonly string[] {
  const closes = /^closed\b/u.test(to) ? ['close-issue'] : [];
  const swaps = stagesOf(to).some((target) => target !== state && target !== 'approval')
    ? ['swap-state-label']
    : [];
  return [...closes, ...swaps];
}

function effectsNamedIn(state: string): readonly string[] {
  const folder = path.join(REPO_ROOT, RESPONSIBILITIES, state);
  const texts = readdirSync(folder).map((file) => readFileSync(path.join(folder, file), 'utf8'));
  return [
    ...new Set(
      texts.flatMap((text) =>
        [...text.matchAll(/effect `([a-z-]+)`/gu)].map((match) => match[1] ?? ''),
      ),
    ),
  ];
}

const PROCESS_FOLDER = 'ai-sdlc';

const ROW_MENTION = /\bthe rows? ((?:`[a-z0-9-]+`(?:,? or|,)? ?)+)/gu;
const ROUTE_STATES: readonly string[] = [...WORK_STATE_NAMES].toSorted(
  (a, b) => b.length - a.length,
);

function rowKeysIn(text: string): readonly string[] {
  return [...text.matchAll(ROW_MENTION)].flatMap((mention) =>
    [...(mention[1] ?? '').matchAll(/`([a-z0-9-]+)`/gu)].map((key) => key[1] ?? ''),
  );
}

function rowStateProblems(
  file: string,
  state: string,
  text: string,
  rows: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  return rowKeysIn(text).flatMap((key) => {
    const from = rows.get(key);
    if (from === undefined) return [`${file}: the row ${key} is in no table`];
    return from.includes(state) ? [] : [`${file}: the row ${key} does not start in ${state}`];
  });
}

function stateOfRoute(file: string): string | undefined {
  const name = path.basename(file, '.md');
  return ROUTE_STATES.find((state) => name === `in-${state}` || name.startsWith(`in-${state}-`));
}

function strangerLinks(file: string, state: string, text: string): readonly string[] {
  const others = ['red', 'green'].filter((other) => other !== state);
  return state !== 'red' && state !== 'green'
    ? []
    : others.flatMap((other) =>
        text.includes(`${RESPONSIBILITIES}/${other}/`)
          ? [`${file}: a ${state} file links a file of ${other}`]
          : [],
      );
}

const SWAP_LINE = /add the effect `swap-state-label`/iu;
const BLOCKED_LINE = /\boutcome (?:is )?`blocked`/u;
const BLOCKED_RECORD =
  /`add-dependency`|`add-label`|markers:question|ask-a-question\.md|Blocked by|file-issue/u;

function processFiles(): readonly string[] {
  return ['responsibilities', 'routes', 'tasks'].flatMap((folder) =>
    readdirSync(path.join(REPO_ROOT, 'ai-sdlc', folder), { recursive: true })
      .map(String)
      .filter((name) => name.endsWith('.md'))
      .map((name) => `ai-sdlc/${folder}/${name}`),
  );
}

function doSectionOf(text: string): string {
  const start = text.indexOf('<do>');
  const end = text.indexOf('</do>');
  return start < 0 || end < start ? text : text.slice(start, end);
}

function swapProblems(
  file: string,
  text: string,
  rows: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const lines = text.split('\n').filter((line) => SWAP_LINE.test(line));
  const line = lines.flatMap((entry) => {
    const keys = rowKeysIn(entry);
    if (keys.length === 0) return [`${file}: a swap line names no row: ${entry.slice(0, 60)}`];
    return keys
      .filter((key) => !rows.has(key))
      .map((key) => `${file}: the row ${key} is in no table`);
  });
  const outcome =
    lines.length > 0 && !text.includes('outcome') ? [`${file}: a swap and no outcome`] : [];
  return [...line, ...outcome];
}

function blockedProblems(file: string, text: string): readonly string[] {
  const units = text.includes('<do>') ? [doSectionOf(text)] : text.split('\n');
  return units.flatMap((unit) => {
    const line = unit.split('\n').find((entry) => BLOCKED_LINE.test(entry));
    return line === undefined || BLOCKED_RECORD.test(unit)
      ? []
      : [`${file}: a blocked end names no record: ${line.slice(0, 60)}`];
  });
}

const JOB_TASKS: readonly string[] = [
  'run-a-sweep',
  'watch-the-team',
  'heal-the-process',
  'polish-the-process',
];

function stepsFiles(): readonly string[] {
  return ['responsibilities', 'routes', 'tasks', 'repository'].flatMap((folder) =>
    readdirSync(path.join(REPO_ROOT, 'ai-sdlc', folder), { recursive: true })
      .map(String)
      .filter((name) => name.endsWith('.md'))
      .map((name) => `ai-sdlc/${folder}/${name}`),
  );
}

function unnamedRows(keys: readonly string[], texts: readonly string[]): readonly string[] {
  return keys.filter((key) => !texts.some((text) => text.includes(`\`${key}\``)));
}

function leaseStepProblems(file: string, text: string): readonly string[] {
  const step = text.split('\n').find((line) => line.startsWith('1. '));
  if (step === undefined) return [`${file}: the task has no step 1`];
  return step.includes('no live lease line')
    ? []
    : [`${file}: step 1 does not stop a pass with no lease`];
}

function realRows(): ReadonlyMap<string, readonly string[]> {
  const parsed = parseTransitions(TABLES.map((file) => ({ file, text: read(file) }))).rows;
  return new Map(parsed.map((row) => [row.key, row.from]));
}

function filesOfStates(): readonly { file: string; state: string }[] {
  const folders = WORK_STATE_NAMES.flatMap((state) =>
    readdirSync(path.join(REPO_ROOT, RESPONSIBILITIES, state)).map((name) => ({
      file: `${RESPONSIBILITIES}/${state}/${name}`,
      state,
    })),
  );
  const routes = readdirSync(path.join(REPO_ROOT, ROUTES)).flatMap((name) => {
    const state = stateOfRoute(name);
    return state === undefined ? [] : [{ file: `${ROUTES}/${name}`, state }];
  });
  return [...folders, ...routes];
}

function problemsOf(
  routeFile: (typeof ROUTE_FILES)[number],
  text: string,
  partial = false,
): readonly string[] {
  return routeDocProblems({
    file: routeFile,
    text,
    folder: PROCESS_FOLDER,
    lines: ROUTE_LINES,
    partial,
  });
}

describe('agent-director docs: unit tests generated from this BDD description: Given the route files, the markers file, the limits file and the inputs file of the process, When the agent-director code that mirrors them is compared with them, Then every switch line that the agent-director decides is in the inventory with the same words, no line of the inventory is stale, the marker prefixes come from the markers file, the limits file gives the watch limits, the inputs file names each input that the code requires, every row of the tables is named by a step, a swap names its row and its outcome, and a blocked end names its record', () => {
  for (const routeFile of ['by-state', 'in-plan-review', 'in-code-review', 'in-merge'] as const) {
    it(`[ADDOC-01-${routeFile}] each switch line of ${routeFile}.md is in the inventory with the same condition and the same file to read, in the same order`, () => {
      expect(problemsOf(routeFile, read(`${ROUTES}/${routeFile}.md`))).toStrictEqual([]);
    });
  }

  it('[ADDOC-02] in-plan.md holds the closed line first, and the inventory names no other line of it', () => {
    expect(problemsOf('in-plan', read(`${ROUTES}/in-plan.md`), true)).toStrictEqual([]);
    expect(ROUTE_LINES.filter((line) => line.file === 'in-plan')).toHaveLength(1);
  });

  it('[ADDOC-03] the inventory names only route files that the folder holds', () => {
    const files = new Set(ROUTE_FILES);
    for (const line of ROUTE_LINES) {
      if (line.file === 'pick-an-option') continue;
      expect(files.has(line.file)).toBe(true);
    }
  });

  it('[ADDOC-04] a doctored copy of a route file is caught by the inventory check: a new line, a changed file to read, a changed condition and a missing line are each named', () => {
    const text = read(`${ROUTES}/in-merge.md`);
    const added = text.replace(
      '</switch>',
      '- When something new: read `ai-sdlc/x.md`.\n\n</switch>',
    );
    expect(problemsOf('in-merge', added)).toStrictEqual([
      'in-merge: the inventory has no line for When something new -> x.md',
    ]);
    const retargeted = text.replace(
      'read `ai-sdlc/responsibilities/merge/queue-a-merge.md`',
      'read `ai-sdlc/routes/in-merge.md`',
    );
    expect(problemsOf('in-merge', retargeted)).toStrictEqual([
      'in-merge: "Otherwise" reads routes/in-merge.md, the inventory has responsibilities/merge/queue-a-merge.md',
    ]);
    const renamed = text.replace('When the queue ejected the PR', 'When the queue dropped the PR');
    expect(problemsOf('in-merge', renamed)).toStrictEqual([
      'in-merge: line 4 is "When the queue dropped the PR", the inventory has "When the queue ejected the PR"',
    ]);
    const cut = text
      .split('\n')
      .filter((line) => !line.startsWith('- When the PR is not merge-ready'))
      .join('\n');
    expect(problemsOf('in-merge', cut).length).toBeGreaterThan(0);
  });

  it('[ADDOC-05] the markers file gives each comment marker the prefix that its first line has', () => {
    const texts = markerPrefixesOf(markerTextsOf(read(MARKERS)));
    expect(texts.find((text) => text.key === 'tests-ready')?.prefix).toBe('RED READY');
    expect(texts.find((text) => text.key === 'verdict-approved')?.prefix).toBe('VERDICT: APPROVED');
    expect(markerKeyOf(texts, 'RED READY round=1 worker=a sha=abc1234')).toBe('tests-ready');
    expect(markerKeyOf(texts, 'PLAN READY round=1 planner=a')).toBe('plan-ready');
  });

  it('[ADDOC-06] the limits file gives the watch limits in milliseconds', () => {
    const { limits, missing } = limitsOf(read(LIMITS));
    for (const key of ['hung-model', 'hung-tool', 'silent-run', 'active-run', 'silence']) {
      expect(missing).not.toContain(key);
    }
    expect([
      limits.hungModel,
      limits.hungTool,
      limits.silentRun,
      limits.activeRun,
      limits.silence,
    ]).toStrictEqual([600_000, 2_400_000, 1_800_000, 7_200_000, 900_000]);
  });

  it('[ADDOC-07] the inputs file names each state that the code requires an input for, and each marker key is in the markers file', () => {
    const inputs = read(INPUTS);
    const section = inputs.slice(
      inputs.indexOf('The inputs that each state needs'),
      inputs.indexOf('The hand-off of a stopped item'),
    );
    const keys = markerTextsOf(read(MARKERS));
    for (const required of REQUIRED_INPUTS) {
      for (const key of required.markers) {
        expect(keys.has(key)).toBe(true);
        if (key !== 'verdict-approved') expect(section).toContain(`tracker.markers:${key}`);
      }
    }
  });

  it('[ADDOC-08] each effect that a responsibility step of a state names is in the allowed effects of that state, except the effects that the step makes conditional', () => {
    for (const state of WORK_STATE_NAMES) {
      const allowed: readonly string[] = allowedEffectsOf(state);
      const missing = effectsNamedIn(state).filter(
        (kind) => !allowed.includes(kind) && !(CONDITIONAL_EFFECTS[state] ?? []).includes(kind),
      );
      expect([state, missing]).toStrictEqual([state, []]);
    }
  });

  it('[ADDOC-09] a worker row of the real tables that leaves its state needs swap-state-label there, and a row that closes the issue needs close-issue, so both are allowed', () => {
    const rows = parseTransitions(TABLES.map((file) => ({ file, text: read(file) }))).rows;
    const skipped = new Set(notWorkerRows());
    const missing = rows
      .filter((entry) => !skipped.has(entry.key))
      .flatMap((row) =>
        WORK_STATE_NAMES.filter((name) => row.from.includes(name)).flatMap((state) => {
          const allowed: readonly string[] = allowedEffectsOf(state);
          return effectsNeededBy(row.to, state)
            .filter((kind) => !allowed.includes(kind))
            .map((kind) => `${row.key} ${state} ${kind}`);
        }),
      );
    expect(missing).toStrictEqual([]);
  });

  it('[ADDOC-12] a row that a file of a state folder or a route of a state names starts in that state, and a file of red links no file of green and the other way round: the real files pass, a row of another state is named, and a row that no table holds is named', () => {
    const rows = realRows();
    const found = filesOfStates().flatMap((entry) =>
      rowStateProblems(entry.file, entry.state, read(entry.file), rows),
    );
    expect(found).toStrictEqual([]);
    const strangers = filesOfStates().flatMap((entry) =>
      strangerLinks(entry.file, entry.state, read(entry.file)),
    );
    expect(strangers).toStrictEqual([]);
    expect(
      strangerLinks('red/x.md', 'red', 'Read `ai-sdlc/responsibilities/green/y.md`.'),
    ).toStrictEqual(['red/x.md: a red file links a file of green']);
    expect(
      rowStateProblems('red/x.md', 'red', 'Add it with the row `green-plan-gap`.', rows),
    ).toStrictEqual(['red/x.md: the row green-plan-gap does not start in red']);
    expect(
      rowStateProblems(
        'red/x.md',
        'red',
        'Add it with the rows `red-to-plan` or `no-such-row`.',
        rows,
      ),
    ).toStrictEqual(['red/x.md: the row no-such-row is in no table']);
    expect(rowStateProblems('red/x.md', 'red', 'No row here.', rows)).toStrictEqual([]);
  });

  it('[ADDOC-11] each line of a responsibility, a route or a task that adds the effect swap-state-label names a row of the tables, and its file names an outcome: the real files pass, a line with no row is named, a row that no table holds is named, and a swap with no outcome is named', () => {
    const rows = realRows();
    const found = processFiles().flatMap((file) => swapProblems(file, read(file), rows));
    expect(found).toStrictEqual([]);
    expect(
      swapProblems(
        'x.md',
        '- Add the effect `swap-state-label` of its row. The outcome is `handed-off`.',
        rows,
      ),
    ).toStrictEqual([
      'x.md: a swap line names no row: - Add the effect `swap-state-label` of its row. The outcome ',
    ]);
    expect(
      swapProblems(
        'x.md',
        '- Add the effect `swap-state-label` with the row `no-such-row`. The outcome is `handed-off`.',
        rows,
      ),
    ).toStrictEqual(['x.md: the row no-such-row is in no table']);
    expect(
      swapProblems('x.md', '- Add the effect `swap-state-label` with the row `red-to-plan`.', rows),
    ).toStrictEqual(['x.md: a swap and no outcome']);
    expect(swapProblems('x.md', 'No swap here.', rows)).toStrictEqual([]);
  });

  it('[ADDOC-14] each line of a responsibility, a route or a task that ends with the outcome blocked names its record: a dependency, a wait label, a question, the ask-a-question file or a blocked case of the work order: the real files pass, a line with no record is named, and a blocked word outside the steps is skipped', () => {
    const found = processFiles().flatMap((file) => blockedProblems(file, read(file)));
    expect(found).toStrictEqual([]);
    expect(
      blockedProblems('x.md', '<do>\n\n- Stop. The outcome is `blocked` with a cause.\n\n</do>'),
    ).toStrictEqual([
      'x.md: a blocked end names no record: - Stop. The outcome is `blocked` with a cause.',
    ]);
    expect(
      blockedProblems(
        'x.md',
        '<do>\n\n- Add the effect `add-dependency`. The outcome is `blocked`.\n\n</do>',
      ),
    ).toStrictEqual([]);
    expect(
      blockedProblems(
        'x.md',
        '<do>\n\n- Work.\n\n</do>\n\n<do-not>\n\n- The outcome is `blocked`.\n\n</do-not>',
      ),
    ).toStrictEqual([]);
  });

  it('[ADDOC-10] every row of the real tables is named in backticks by a file under responsibilities, routes, tasks or repository: the real tables pass, a row that no file names is named, and an empty table gives no problem', () => {
    const texts = stepsFiles().map((file) => read(file));
    const keys = [...realRows().keys()];
    expect(keys.length).toBeGreaterThan(40);
    expect(unnamedRows(keys, texts)).toStrictEqual([]);
    expect(unnamedRows([...keys, 'x-row'], texts)).toStrictEqual(['x-row']);
    expect(unnamedRows([], texts)).toStrictEqual([]);
  });

  it('[ADDOC-13] step 1 of each job task stops a pass whose order holds no lease of its job: the four real tasks pass, a step 1 without the words is named, and a task with no step 1 is named', () => {
    const found = JOB_TASKS.flatMap((name) =>
      leaseStepProblems(`${name}.md`, read(`ai-sdlc/tasks/${name}.md`)),
    );
    expect(found).toStrictEqual([]);
    expect(
      leaseStepProblems(
        'x.md',
        '<steps>\n\n1. When your prompt names no job order: stop.\n\n</steps>',
      ),
    ).toStrictEqual(['x.md: step 1 does not stop a pass with no lease']);
    expect(leaseStepProblems('x.md', '<steps>\n\n</steps>')).toStrictEqual([
      'x.md: the task has no step 1',
    ]);
  });
});
