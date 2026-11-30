/*
Feature: wiring of a module-level run (T-1334)
  As the migrate-run rule
  I want to plan a wiring constant in front of a run at module level
  So that the wrapper op does not build a handle on every run

  Scenario: the run sits at module level and the map is a constant declared above it
    Given `const flaky = {...}; const r = await run(p, flaky);`
    Then the plan names `flakyWiring` and anchors at the start of the run statement

  Scenario: a comment above the run statement stays attached to it
    Given a line comment directly above the run statement
    Then the anchor is the start of the comment

  Scenario: the run sits in a function (exceptional)
    Given the run inside `async function go() { ... }`
    Then there is no plan

  Scenario: the map is declared after the run, is not a variable, or has another run (exceptional)
    Given each case
    Then there is no plan

  Scenario: the name is taken (exceptional)
    Given a binding or a mention of `flakyWiring` anywhere in the file
    Then there is no plan

  Scenario: run calls are counted by their map identifier
    Given three runs, two over `a` and one over `b`, and one run with an object literal
    Then the counts are a: 2 and b: 1

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { countRunMaps, planWiring } from '../../src/rules/migrate-run/wire-hoist.ts';
import { findAll, parse } from '../support/parse.ts';

function plan(source: string, map: string): { name: string; anchor: number } | undefined {
  const parsed = parse(source);
  const program = parsed.program as unknown as NodeRecord;
  const [run] = findAll(parsed.program, (node) => {
    const record = node as unknown as NodeRecord;
    const callee = record['callee'] as NodeRecord | undefined;
    return record['type'] === 'CallExpression' && callee?.['name'] === 'run';
  });
  const [declarator] = findAll(parsed.program, (node) => {
    const record = node as unknown as NodeRecord;
    return record['type'] === 'VariableDeclarator' && (record['id'] as NodeRecord)['name'] === map;
  });
  if (run === undefined) throw new Error('no run call in the source');
  return planWiring(
    parsed.sourceCode,
    run as unknown as NodeRecord,
    map,
    declarator as unknown as NodeRecord | undefined,
    countRunMaps(program),
  );
}

const MAP = 'const flaky = { store: () => impl };\n';

describe('planWiring', () => {
  it('[T-1334] plans a wiring in front of a module-level run', () => {
    const source = `${MAP}const r = await run(p, flaky);`;
    expect(plan(source, 'flaky')).toEqual({ name: 'flakyWiring', anchor: MAP.length });
  });

  it('[T-1334] keeps a comment above the run statement attached', () => {
    const source = `${MAP}// run it\nconst r = await run(p, flaky);`;
    expect(plan(source, 'flaky')?.anchor).toBe(MAP.length);
  });

  it('[T-1334] plans in front of an exported run statement', () => {
    expect(plan(`${MAP}export const r = await run(p, flaky);`, 'flaky')?.name).toBe('flakyWiring');
  });

  it('[T-1334] gives no plan for a run inside a function', () => {
    expect(plan(`${MAP}async function go() { return run(p, flaky); }`, 'flaky')).toBeUndefined();
  });

  it('[T-1334] gives no plan when the map is declared after the run', () => {
    expect(plan('const r = await run(p, flaky);\nconst flaky = {};', 'flaky')).toBeUndefined();
  });

  it('[T-1334] gives no plan when the map is not a variable of the file', () => {
    expect(plan('const r = await run(p, flaky);', 'flaky')).toBeUndefined();
  });

  it('[T-1334] gives no plan when another run hands over the same map', () => {
    const source = `${MAP}const a = await run(p, flaky);\nconst b = await run(q, flaky);`;
    expect(plan(source, 'flaky')).toBeUndefined();
  });

  it('[T-1334] gives no plan when the wiring name is taken', () => {
    expect(plan(`${MAP}const flakyWiring = 1;\nconst r = await run(p, flaky);`, 'flaky')).toBe(
      undefined,
    );
  });
});

describe('countRunMaps', () => {
  it('[T-1334] counts runs by the identifier of their second argument', () => {
    const parsed = parse('run(p, a); run(q, a); run(r, b); run(s, {}); other(t, a);');
    const counts = countRunMaps(parsed.program as unknown as NodeRecord);
    expect(counts.get('a')).toBe(2);
    expect(counts.get('b')).toBe(1);
    expect(counts.size).toBe(2);
  });
});
