import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { limitsOf } from '../../../../ze-factory/legacy/agent-director/src/limits.ts';
import { markerTextsOf } from '../../../../ze-factory/legacy/agent-director/src/markers.ts';
import { WORK_STATE_NAMES } from '../../../../ze-factory/legacy/agent-director/src/constants.ts';
import { routeDocProblems } from '../../../../ze-factory/legacy/agent-director/src/route-docs.ts';
import {
  REQUIRED_INPUTS,
  ROUTE_LINES,
} from '../../../../ze-factory/legacy/agent-director/src/route.ts';
import {
  parseTransitions,
  stagesOf,
} from '../../../../ze-factory/legacy/agent-director/src/transition-docs.ts';
import {
  allowedEffectsOf,
  notWorkerRows,
} from '../../../../ze-factory/legacy/agent-director/src/transition-rows.ts';
import {
  markerKeyOf,
  markerPrefixesOf,
} from '../../../../ze-factory/legacy/agent-director/src/route-facts.ts';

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

describe('agent-director docs: unit tests generated from this BDD description: Given the route files, the markers file, the limits file and the inputs file of the process, When the agent-director code that mirrors them is compared with them, Then every switch line that the agent-director decides is in the inventory with the same words, no line of the inventory is stale, the marker prefixes come from the markers file, the limits file gives the watch limits and the inputs file names each input that the code requires', () => {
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
      'in-merge: line 3 is "When the queue dropped the PR", the inventory has "When the queue ejected the PR"',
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
    ]).toStrictEqual([600_000, 1_200_000, 1_800_000, 7_200_000, 900_000]);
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
});
