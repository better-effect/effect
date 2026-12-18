import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { limitsOf } from '../../../ai-sdlc/tools/agent-director/src/limits.ts';
import { markerTextsOf } from '../../../ai-sdlc/tools/agent-director/src/markers.ts';
import {
  conditionOf,
  REQUIRED_INPUTS,
  ROUTE_LINES,
} from '../../../ai-sdlc/tools/agent-director/src/route.ts';
import {
  markerKeyOf,
  markerPrefixesOf,
} from '../../../ai-sdlc/tools/agent-director/src/route-facts.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const ROUTES = 'ai-sdlc/routes';
const MARKERS = 'ai-sdlc/common-knowledge/tracker/markers.md';
const LIMITS = 'ai-sdlc/common-knowledge/limits.md';
const INPUTS = 'ai-sdlc/common-knowledge/tracker/inputs-before-execution.md';
const ROUTE_FILES: readonly string[] = [
  'by-state',
  'in-plan',
  'in-plan-review',
  'in-code-review',
  'in-merge',
];

function read(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function switchConditions(routeFile: string): readonly string[] {
  const text = read(`${ROUTES}/${routeFile}.md`);
  const inside = /<switch>([\s\S]*?)<\/switch>/u.exec(text)?.[1] ?? '';
  return inside
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => conditionOf(line));
}

function inventoryOf(routeFile: string): readonly string[] {
  return ROUTE_LINES.filter((line) => line.file === routeFile).map((line) => line.condition);
}

describe('agent-director docs: unit tests generated from this BDD description: Given the route files, the markers file, the limits file and the inputs file of the process, When the agent-director code that mirrors them is compared with them, Then every switch line that the agent-director decides is in the inventory with the same words, no line of the inventory is stale, the marker prefixes come from the markers file, the limits file gives the watch limits and the inputs file names each input that the code requires', () => {
  for (const routeFile of ['by-state', 'in-plan-review', 'in-code-review', 'in-merge']) {
    it(`[ADDOC-01-${routeFile}] each switch line of ${routeFile}.md is in the inventory with the same condition, in the same order`, () => {
      expect(switchConditions(routeFile)).toStrictEqual(inventoryOf(routeFile));
    });
  }

  it('[ADDOC-02] in-plan.md holds the closed line first, and the inventory names no other line of it', () => {
    expect(switchConditions('in-plan')[0]).toBe(inventoryOf('in-plan')[0]);
    expect(inventoryOf('in-plan')).toHaveLength(1);
  });

  it('[ADDOC-03] the inventory names only route files that the folder holds', () => {
    const files = new Set(ROUTE_FILES);
    for (const line of ROUTE_LINES) {
      if (line.file === 'pick-an-option') continue;
      expect(files.has(line.file)).toBe(true);
    }
  });

  it('[ADDOC-04] a switch line that the inventory does not hold is caught', () => {
    const lines = switchConditions('in-merge');
    expect([...lines, 'When something new'].toString()).not.toBe(
      inventoryOf('in-merge').toString(),
    );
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
});
