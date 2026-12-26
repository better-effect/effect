import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { asRecord, identifierName } from '../../src/kit/ast.ts';
import { countRunMaps, planWiring } from '../../src/rules/migrate-run/wire-hoist.ts';
import { findAll, parse } from '../support/parse.ts';

function plan(source: string, map: string): { name: string; anchor: number } | undefined {
  const parsed = parse(source);
  const program = asRecord(parsed.program);
  const [run] = findAll(parsed.program, (node) => {
    const record = asRecord(node);
    return record['type'] === 'CallExpression' && identifierName(record['callee']) === 'run';
  });
  const [declarator] = findAll(parsed.program, (node) => {
    const record = asRecord(node);
    return record['type'] === 'VariableDeclarator' && identifierName(record['id']) === map;
  });
  if (run === undefined) return panic(new Error('no run call in the source'));
  return planWiring(
    parsed.sourceCode,
    asRecord(run),
    map,
    declarator === undefined ? undefined : asRecord(declarator),
    countRunMaps(program),
  );
}

const MAP = 'const flaky = { store: () => impl };\n';

describe('planWiring', () => {
  it('[T-1334] plans a wiring in front of a module-level run', () => {
    const source = `${MAP}const r = await run(p, flaky);`;
    expect(plan(source, 'flaky')).toStrictEqual({ name: 'flakyWiring', anchor: MAP.length });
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
    expect(
      plan(`${MAP}const flakyWiring = 1;\nconst r = await run(p, flaky);`, 'flaky'),
    ).toBeUndefined();
  });
});

describe('countRunMaps', () => {
  it('[T-1334] counts runs by the identifier of their second argument', () => {
    const parsed = parse('run(p, a); run(q, a); run(r, b); run(s, {}); other(t, a);');
    const counts = countRunMaps(asRecord(parsed.program));
    expect(counts.get('a')).toBe(2);
    expect(counts.get('b')).toBe(1);
    expect(counts.size).toBe(2);
  });
});
