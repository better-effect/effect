import assert from 'node:assert/strict';
import type { Fix, Fixer } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { coreNames } from '../../src/kit/core-ops.ts';
import { signalPlace } from '../../src/rules/forward-signal/place.ts';
import { fixerOf } from '../support/fakes.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type PatternFix = (fixer: Fixer, pattern: NodeRecord, name: string) => Fix;

const isPatternFix = (value: unknown): value is PatternFix => typeof value === 'function';

async function load(): Promise<PatternFix> {
  const found: unknown = Reflect.get(await import('../../src/kit/edits.ts'), 'addToObjectPattern');
  if (!isPatternFix(found)) throw new Error('src/kit/edits.ts exports no addToObjectPattern');
  return found;
}

type Range = readonly [number, number];

const edit = (range: Range, text: string): Fix => ({ range: [range[0], range[1]], text });

/** A fixer that only describes each edit. */
const FIXER = fixerOf({
  replaceTextRange: (range: Range, text: string) => edit(range, text),
  insertTextBeforeRange: (range: Range, text: string) => edit([range[0], range[0]], text),
  insertTextAfterRange: (range: Range, text: string) => edit([range[1], range[1]], text),
});

const applied = (code: string, fix: Fix): string =>
  `${code.slice(0, fix.range[0])}${fix.text}${code.slice(fix.range[1])}`;

describe('addToObjectPattern', () => {
  it('[PE-01] a name is added to an empty pattern, after the last property and before a rest element', async () => {
    const addToObjectPattern = await load();
    const added = (pattern: string, name: string): string => {
      const code = `take((${pattern}) => 0);`;
      const node = asRecord(nodeOf(parse(code), 'ObjectPattern'));
      return applied(code, addToObjectPattern(FIXER, node, name));
    };
    expect(added('{}', 'x')).toBe('take(({ x }) => 0);');
    expect(added('{ a, b }', 'x')).toBe('take(({ a, b, x }) => 0);');
    expect(added('{ a, ...rest }', 'x')).toBe('take(({ a, x, ...rest }) => 0);');
  });

  it('[PE-02] a record without a list of properties is written as an empty pattern (invalid)', async () => {
    const addToObjectPattern = await load();
    for (const pattern of [{ range: [0, 2] }, { range: [0, 2], properties: 'none' }]) {
      expect(applied('{}', addToObjectPattern(FIXER, pattern, 'x'))).toBe('{ x }');
    }
  });

  it('[PE-03] a failing fixer is not swallowed (exceptional)', async () => {
    const addToObjectPattern = await load();
    const failing = fixerOf({
      replaceTextRange: (): never => {
        throw new Error('no edit');
      },
    });
    expect(() => addToObjectPattern(failing, { range: [0, 2] }, 'x')).toThrow('no edit');
  });
});

const OP = "import { op } from '@better-effect/core';\n";
const AIRLOCK = "import { airlock } from '@better-effect/core';\n";

function functionsOf(parsed: Parsed): NodeRecord {
  const found = findAll(
    parsed.program,
    (node) => asRecord(node)['type'] === 'ArrowFunctionExpression',
  )[0];
  assert(found !== undefined, 'the source holds no arrow function');
  return asRecord(found);
}

function placeIn(code: string): ReturnType<typeof signalPlace> {
  const parsed = parse(code);
  const names = coreNames(parsed.program);
  return signalPlace(functionsOf(parsed), names, code);
}

function written(code: string): string | undefined {
  const place = placeIn(code);
  const fix = place?.edits(FIXER)[0];
  return fix === undefined ? undefined : applied(code, fix);
}

describe('signalPlace on functions without an editable parameter', () => {
  it('[PE-04] [regression] a function without parameters gets the signal into its parentheses', () => {
    const body = `${OP}op()(async () => 0);`;
    const callback = `${AIRLOCK}airlock({})(async () => 0);`;
    expect(written(body)).toBe(`${OP}op()(async ({ signal }) => 0);`);
    expect(written(callback)).toBe(`${AIRLOCK}airlock({})(async (signal) => 0);`);
    for (const code of [body, callback]) {
      const place = placeIn(code);
      expect([place?.valueText, place?.guardName, place?.adds]).toEqual(['signal', 'signal', true]);
    }
  });

  it('[PE-05] [regression] a parameter shape the rule does not edit has no signal place (invalid)', () => {
    expect(placeIn(`${OP}op()(async ([first]) => 0);`)).toBeUndefined();
    expect(placeIn(`${AIRLOCK}airlock({})(async ({ url }) => 0);`)).toBeUndefined();
  });

  it('[PE-06] [regression] a function record without a body has no signal place (exceptional)', () => {
    const record = { type: 'ArrowFunctionExpression', params: [], range: [0, 0] };
    expect(signalPlace(record, new Map(), '')).toBeUndefined();
  });
});
