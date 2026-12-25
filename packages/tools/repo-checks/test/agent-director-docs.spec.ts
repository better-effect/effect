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
const CLOSE_LINE = /add the effect `close-issue`/iu;
const BLOCKED_LINE = /\boutcome (?:is )?`blocked`/u;
const BLOCKED_RECORD =
  /`add-dependency`|`add-label`|markers:question|ask-a-question\.md|Blocked by|file-issue/u;
const ITEM_START = /^(?:- |\d+\. )/u;

function itemsOf(text: string): readonly string[] {
  const items: string[] = [];
  for (const line of text.split('\n')) {
    const last = items.length - 1;
    if (ITEM_START.test(line) || last < 0 || line.trim() === '') items.push(line);
    else items[last] = `${items[last] ?? ''}\n${line}`;
  }
  return items.filter((item) => item.trim() !== '');
}

function processFiles(
  folders: readonly string[] = ['responsibilities', 'routes', 'tasks'],
): readonly string[] {
  return folders.flatMap((folder) =>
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

function isEnd(item: string): boolean {
  return SWAP_LINE.test(item) || CLOSE_LINE.test(item);
}

function outcomeAfter(items: readonly string[], index: number): boolean {
  const rest = items.slice(index + 1);
  const stop = rest.findIndex((item) => !isEnd(item));
  const reach = stop < 0 ? rest : rest.slice(0, stop + 1);
  return reach.some((item) => item.includes('outcome'));
}

function outcomeProblems(file: string, items: readonly string[]): readonly string[] {
  return items.flatMap((item, index) =>
    isEnd(item) &&
    !item.includes('outcome') &&
    !(items[index - 1] ?? '').includes('outcome') &&
    !outcomeAfter(items, index)
      ? [`${file}: a swap or a close and no outcome: ${item.slice(0, 60)}`]
      : [],
  );
}

function swapProblems(
  file: string,
  text: string,
  rows: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const items = itemsOf(withoutDoNot(text));
  const line = items
    .filter((entry) => SWAP_LINE.test(entry))
    .flatMap((entry) => {
      const keys = rowKeysIn(entry);
      if (keys.length === 0) return [`${file}: a swap line names no row: ${entry.slice(0, 60)}`];
      return keys
        .filter((key) => !rows.has(key))
        .map((key) => `${file}: the row ${key} is in no table`);
    });
  return [...line, ...outcomeProblems(file, items)];
}

function blockedProblems(file: string, text: string): readonly string[] {
  const scanned = text.includes('<do>') ? doSectionOf(text) : withoutDoNot(text);
  return itemsOf(scanned).flatMap((unit) => {
    const line = unit.split('\n').find((entry) => BLOCKED_LINE.test(entry));
    return line === undefined || BLOCKED_RECORD.test(unit)
      ? []
      : [`${file}: a blocked end names no record: ${line.slice(0, 60)}`];
  });
}

const JOB_TASKS: readonly string[] = [
  'run-a-sweep',
  'triage-the-backlog',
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

function withoutDoNot(text: string): string {
  return text.replaceAll(/<do-not>[\s\S]*?<\/do-not>/gu, '');
}

function unnamedRows(
  keys: readonly string[],
  homes: ReadonlyMap<string, readonly string[]>,
  files: readonly { text: string; states: readonly string[] }[],
): readonly string[] {
  return keys.filter((key) => {
    const from = (homes.get(key) ?? []).filter((state) => ROUTE_STATES.includes(state));
    return !files.some(
      (file) =>
        (from.length === 0 || file.states.some((state) => from.includes(state))) &&
        withoutDoNot(file.text).includes(`\`${key}\``),
    );
  });
}

function rowFiles(): readonly { text: string; states: readonly string[] }[] {
  const shared = ['any-stage', 'waiting-on-a-person'].flatMap((folder) =>
    readdirSync(path.join(REPO_ROOT, RESPONSIBILITIES, folder)).map((name) => ({
      text: read(`${RESPONSIBILITIES}/${folder}/${name}`),
      states: ROUTE_STATES,
    })),
  );
  const own = filesOfStates().map((entry) => ({ text: read(entry.file), states: [entry.state] }));
  const rest = stepsFiles().map((file) => ({ text: read(file), states: [] }));
  return [...shared, ...own, ...rest];
}

const SCRATCH_ROUTES: readonly string[] = ['in-plan', 'in-plan-review'];

function scratchLineProblems(file: string, text: string): readonly string[] {
  const missing = ['scratch worktree', '`inputs/measurements.md`', '`scratch-worktree`'].filter(
    (word) => !text.includes(word),
  );
  return missing.map((word) => `${file}: the route does not say ${word}`);
}

function leaseStepProblems(file: string, text: string): readonly string[] {
  const step = text.split('\n').find((line) => line.startsWith('1. '));
  if (step === undefined) return [`${file}: the task has no step 1`];
  return step.includes('this pass has no lease') && step.includes('A job order proves')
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

  it('[ADDOC-11] each line of a responsibility, a route or a task that adds the effect swap-state-label names a row of the tables, and each swap or close has an outcome in its own item, in the item before, or in a later item that no step separates from it, where only swaps and closes may lie between: the real files pass, a line with no row is named, a row that no table holds is named, and a swap or a close with no outcome is named', () => {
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
    ).toStrictEqual([
      'x.md: a swap or a close and no outcome: - Add the effect `swap-state-label` with the row `red-to-pla',
    ]);
    expect(
      swapProblems(
        'x.md',
        '- Check the file.\n\n- Add the effect `close-issue` with the reason `completed`.\n\n- Check the file.\n\n- The outcome is `completed`.',
        rows,
      ),
    ).toStrictEqual([
      'x.md: a swap or a close and no outcome: - Add the effect `close-issue` with the reason `completed`.',
    ]);
    expect(
      swapProblems(
        'x.md',
        '- Add the effect `close-issue` with the reason `completed`.\n\n- The outcome is `completed`.',
        rows,
      ),
    ).toStrictEqual([]);
    expect(
      swapProblems(
        'x.md',
        '- The outcome is `handed-off`.\n\n- Add the effect `swap-state-label` with the row `red-to-plan`.',
        rows,
      ),
    ).toStrictEqual([]);
    expect(
      swapProblems(
        'x.md',
        '- Add the effect `swap-state-label` with the row `red-to-plan`.\n\n- Add the effect `swap-state-label` with the row `plan-changes`.\n\n- The outcome is `handed-off`.',
        rows,
      ),
    ).toStrictEqual([]);
    expect(
      swapProblems(
        'x.md',
        '- Work.\n\n- The outcome is `done`.\n\n<do-not>\n\n- Add the effect `swap-state-label`.\n\n</do-not>',
        rows,
      ),
    ).toStrictEqual([]);
    expect(swapProblems('x.md', 'No swap here.', rows)).toStrictEqual([]);
  });

  it('[ADDOC-14] each line of a responsibility, a route or a task that ends with the outcome blocked names its record: a dependency, a wait label, a question, the ask-a-question file or a blocked case of the work order: the real files pass, a line with no record is named, and a blocked word outside the steps is skipped', () => {
    const found = processFiles(['responsibilities', 'routes', 'tasks', 'common-knowledge']).flatMap(
      (file) => blockedProblems(file, read(file)),
    );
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
    expect(
      blockedProblems(
        'x.md',
        '<do>\n\n- Add the effect `add-dependency`. Go on.\n\n- Stop. The outcome is `blocked` with a cause.\n\n</do>',
      ),
    ).toStrictEqual([
      'x.md: a blocked end names no record: - Stop. The outcome is `blocked` with a cause.',
    ]);
    expect(
      blockedProblems('x.md', '- Say the cause.\n\n- The outcome is `blocked`.'),
    ).toStrictEqual(['x.md: a blocked end names no record: - The outcome is `blocked`.']);
  });

  it('[ADDOC-10] every row of the real tables is named in backticks by a file of a state in its from, a route of that state, or a file of any-stage or waiting-on-a-person, outside a do-not section, and a row with no work state in its from by any file: the real tables pass, a row that no such file names is named, a row named only in a file of another state is named, a row named only in a do-not section is named, a row with no work state in its from may be named anywhere, and an empty table gives no problem', () => {
    const files = rowFiles();
    const rows = realRows();
    const keys = [...rows.keys()];
    expect(keys.length).toBeGreaterThan(40);
    expect(unnamedRows(keys, rows, files)).toStrictEqual([]);
    expect(unnamedRows([...keys, 'x-row'], rows, files)).toStrictEqual(['x-row']);
    const homes = new Map([['x-row', ['red']]]);
    expect(
      unnamedRows(['x-row'], homes, [{ text: 'Use the row `x-row`.', states: ['green'] }]),
    ).toStrictEqual(['x-row']);
    expect(
      unnamedRows(['x-row'], homes, [
        { text: '<do-not>\n\n- Use the row `x-row`.\n\n</do-not>', states: ['red'] },
      ]),
    ).toStrictEqual(['x-row']);
    expect(
      unnamedRows(['x-row'], homes, [{ text: 'Use the row `x-row`.', states: ['red'] }]),
    ).toStrictEqual([]);
    expect(
      unnamedRows(['x-row'], new Map([['x-row', []]]), [
        { text: 'Use the row `x-row`.', states: [] },
      ]),
    ).toStrictEqual([]);
    expect(unnamedRows([], rows, files)).toStrictEqual([]);
  });

  it('[ADDOC-15] the routes of plan and plan review say that the runner made the scratch worktree and names inputs/measurements.md and the request that is asked for only when none was made: the real routes pass, a route with no such line is named, and a route that lacks only the file name is named once (valid, invalid, exceptional)', () => {
    const found = SCRATCH_ROUTES.flatMap((name) =>
      scratchLineProblems(name, read(`${ROUTES}/${name}.md`)),
    );
    expect(found).toStrictEqual([]);
    expect(scratchLineProblems('x.md', 'Route by the marker.')).toHaveLength(3);
    expect(
      scratchLineProblems(
        'x.md',
        'The runner made a scratch worktree. Ask with the request `scratch-worktree`.',
      ),
    ).toStrictEqual(['x.md: the route does not say `inputs/measurements.md`']);
  });

  it('[ADDOC-13] step 1 of each job task stops a pass with no job order and says that a job order proves the lease: the five real tasks pass, a step 1 without the words is named, and a task with no step 1 is named', () => {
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

  it('[ADDOC-16] no step of a responsibility, a route, a task or a command file tells a worker model to run the spec, the tests or a pnpm command: the director runs every command, and the steps say read the report or ask with run-tests or run-target (valid, invalid)', () => {
    const order: Readonly<RegExp> =
      /(?:^|[-.:] |\. )(?:Run|Rerun) (?:the|each|that|this|your) (?:specs?|tests?|test suites?)\b|\b[Rr]un `pnpm/u;
    const folders = [
      RESPONSIBILITIES,
      ROUTES,
      'ai-sdlc/tasks',
      'ai-sdlc/common-knowledge/commands',
    ];
    const filesOf = (folder: string): readonly string[] =>
      readdirSync(path.join(REPO_ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) {
          return filesOf(`${folder}/${entry.name}`);
        }
        return entry.name.endsWith('.md') ? [`${folder}/${entry.name}`] : [];
      });
    const found = folders.flatMap(filesOf).flatMap((file) =>
      read(file)
        .split('\n')
        .flatMap((line, at) => (order.test(line) ? [`${file}:${String(at + 1)}`] : [])),
    );
    expect(found).toStrictEqual([]);
    expect(order.test('- Run the spec. This step is an explicit request to run the tests.')).toBe(
      true,
    );
    expect(order.test('- Run the tests of the project.')).toBe(true);
    expect(order.test('Then run `pnpm nx run x:test`.')).toBe(true);
    expect(
      order.test('- Ask the director to run the tests of the project with a `run-tests` request.'),
    ).toBe(false);
    expect(order.test('- Read the report of the run of the spec.')).toBe(false);
  });

  it('[ADDOC-17] the triage of the backlog is a job of the process: AGENTS.md routes the prompt to its task before the generic lines, the task holds the lease step, the priority step and the intake step in this order, and the limits file holds its line (valid, invalid)', () => {
    const agents = read('AGENTS.md').split('\n');
    const line = (start: string): number => agents.findIndex((entry) => entry.includes(start));
    const triage = line('When the prompt asks for a triage of the backlog');
    expect(triage).toBeGreaterThan(line('When the prompt names a job order'));
    expect(triage).toBeLessThan(line('When the prompt reports a bug'));
    expect(triage).toBeLessThan(line('Otherwise:'));
    expect(agents[triage]).toBe(
      '- When the prompt asks for a triage of the backlog: read `ai-sdlc/tasks/triage-the-backlog.md`.',
    );
    const steps = read('ai-sdlc/tasks/triage-the-backlog.md')
      .split('\n')
      .filter((entry) => /^\d+\. /u.test(entry))
      .map((entry) => entry.replace(/^\d+\. /u, '').slice(0, 40));
    expect(steps.slice(1, 3)).toStrictEqual([
      '`ai-sdlc/responsibilities/backlog/give-a',
      '`ai-sdlc/responsibilities/backlog/take-a',
    ]);
    expect(steps).toHaveLength(4);
    expect(read(LIMITS)).toContain('- `triage`: The triage runs every 5 minutes.');
    expect(read('AGENTS.md')).not.toContain(
      'triage-the-backlog.md`.\n- When the prompt asks for a sweep',
    );
  });

  it('[ADDOC-18] the two intake responsibilities are true for a sweep and for a triage, the sweep keeps its condition about the mover of every open PR, and an intake limit, when the file has one, and the WIP text name both jobs (valid, invalid)', () => {
    const priority = read('ai-sdlc/responsibilities/backlog/give-an-issue-a-priority.md');
    expect(priority).toContain('- A sweep, a triage or the watch runs.');
    const take = read('ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md');
    expect(take).toContain(
      '- A triage runs. Or a sweep runs, and in this pass it named the mover of every open PR.',
    );
    expect(take).toMatch(
      /- Do not take more in one pass than the limit\.|- No limit holds back an issue\./u,
    );
    expect(take).not.toContain('in one sweep');
    const wip = read('ai-sdlc/common-knowledge/claiming/wip-limits.md');
    expect(wip).toContain('The sweep and the triage take issues into plan.');
    expect(wip).not.toContain('Only the sweep takes issues into plan');
    const intake = read(LIMITS)
      .split('\n')
      .find((entry) => entry.startsWith('- `intake`:'));
    if (intake === undefined) return;
    expect(intake).toMatch(
      /^- `intake`: At most \d+ pickable issues in plan\. At least 2 for each active planner\. The room of one pass is 20 new ones in one pass of the triage, or 2 for each active planner when that is more/u,
    );
    expect(intake).toContain('A pass of the sweep takes at most 5.');
    expect(intake).toContain(
      'An active planner is a worker slot of the run that may take the plan stage.',
    );
  });

  it('[ADDOC-19] the intake responsibilities use the intake input of the order, the runner doc names the file, the fields and the failure rule, and the sweep path counts or searches by itself (valid, invalid)', () => {
    const take = read('ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md');
    expect(take).toContain('`inputs/intake.json`');
    for (const word of ['`pickableInPlan`', '`room`', '`candidates`', 'is missing']) {
      expect(take).toContain(word);
    }
    expect(take).toContain('read the labels of that candidate again');
    expect(take).toMatch(
      /count the pickable issues in plan right before you take the first one|names no intake input \(a sweep\), search the open issues with no stage yourself/u,
    );
    const priority = read('ai-sdlc/responsibilities/backlog/give-an-issue-a-priority.md');
    expect(priority).toContain('`unprioritized`');
    const doc = read('ze-factory/docs/runner/jobs.md');
    for (const word of [
      '`inputs/intake.json`',
      '`pickableInPlan`',
      '`room`',
      '`candidates`',
      '`unprioritized`',
      '`intake-input-missing`',
      '`taken`',
      '`deferred`',
      '`intake-taken`',
      '`job-result-invalid`',
      '`intake.runnerTakes`',
    ]) {
      expect(doc).toContain(word);
    }
    for (const word of ['`taken`', '`deferred`']) {
      expect(take).toContain(word);
    }
    expect(doc).not.toContain('no prepared list');
    expect(read('ai-sdlc/tasks/triage-the-backlog.md')).not.toContain('intake.json');
  });
});

const CODE_RULES = 'ai-sdlc/repository/knowledge/code.md';
const FINDINGS = 'ai-sdlc/common-knowledge/review/findings.md';
const PLAN_VERDICT = 'ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md';
const CODE_VERDICT = 'ai-sdlc/responsibilities/code-review/write-the-code-verdict.md';
const TEST_VERDICT = 'ai-sdlc/responsibilities/red-review/write-the-test-verdict.md';
const VERDICT_FILES = [PLAN_VERDICT, CODE_VERDICT, TEST_VERDICT] as const;
const REPEATED_FIX_STEP =
  '- When a fix repeats as often as `ai-sdlc/common-knowledge/review/findings.md` says: add one more effect `file-issue` for the lint issue, before the verdict. This holds also when each finding is critical.';

describe('a repeated code fix becomes a lint rule: unit tests generated from this BDD description: Given the code rules, the findings file and the three verdict files, When a pattern can occur more than three times or the same fix is asked for the third time, Then the code rules give that pattern a lint rule whose error says how to fix it and widen an existing rule first, the findings file says when to file a lint issue and when to file nothing, and each verdict file tells the reviewer to file that issue also when each finding is critical', () => {
  it('[ADDOC-20] the code rules say that a pattern that can occur more than three times gets a lint rule whose error says how to fix it, and that an existing rule is widened first (valid)', () => {
    const code = read(CODE_RULES);
    const start = code.indexOf('## Every decision is enforced');
    const section = code.slice(start, code.indexOf('<setup>', start));
    expect(section).toContain(
      '- A code pattern that can occur more than three times gets a lint rule. The error of the rule says how to fix the pattern.',
    );
    expect(section).toContain(
      '- Widen an existing rule before you add a new one. The page `docs/rules/lint-rules.md` lists the rules.',
    );
  });

  it('[ADDOC-21] the findings file says to file a lint issue the third time the same fix is asked, what counts as one time, and what the issue holds (valid)', () => {
    const findings = read(FINDINGS);
    expect(findings).toContain(
      '- When the same fix of a code pattern is asked for the third time, file a lint issue for the pattern. Count each place that needs the fix once: the places in the artifact under review, and the places that earlier verdicts in your inputs name.',
    );
    expect(findings).toContain(
      '- The lint issue holds the pattern, a bad and a good example, and the text of the error with the fix. It names the lint epic. Write it as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says.',
    );
    expect(findings).toContain(
      '- The lint issue is separate from the follow-up issue of the findings that are not critical. It does not make a finding critical.',
    );
  });

  it('[ADDOC-22] the findings file says to file no lint issue when a rule or an open issue covers the pattern, or when no tool can check it, and to say which (invalid)', () => {
    expect(read(FINDINGS)).toContain(
      '- File no lint issue when a rule covers the pattern, when an open issue in your inputs asks for that rule, or when no tool can check the pattern. Say which one is true in the finding. `ai-sdlc/repository/knowledge/code.md` names the page of the rules.',
    );
  });

  it('[ADDOC-23] each verdict file tells the reviewer to file one lint issue when a fix repeats, also when each finding is critical, and the test verdict contract permits that issue (exceptional)', () => {
    for (const file of VERDICT_FILES) {
      expect(read(file)).toContain(REPEATED_FIX_STEP);
    }
    const testVerdict = read(TEST_VERDICT);
    expect(testVerdict).toContain('- issue: one lint issue for each pattern whose fix repeats.');
    expect(testVerdict).toContain(
      '- retry: read-back: the verdicts on the PR and the open follow-up and lint issues, before a second post.',
    );
  });
});
