/*
Feature: Wrapper chains
  As a rule author of max-wrapper-depth and suggest-extract
  I want one model of nested wrapper calls around an op
  So that both rules count and compare the same chains

  Scenario: default wrappers
    Given the shipped defaults
    Then core lists timeout, shield, provide, recover, map, mapError, tap, orElse
    And schedule lists retry and repeat, cache lists memo, otel lists traced

  Scenario: depth one
    Given timeout(op(...), 1000)
    Then the chain has one link named timeout with opArgIndex 0

  Scenario: depth two to four, outermost first
    Given timeout(retry(recover(shield(base)), opts), 1000)
    Then the chain is timeout, retry, recover, shield in that order, each with its call node

  Scenario: traced takes the name first
    Given traced('name', retry(base))
    Then the first link is traced with opArgIndex 1 and the chain continues into retry

  Scenario: a non-wrapper call stops the chain
    Given timeout(makeOp(), 1)
    Then the chain has one link, and a call that is not a wrapper gives an empty chain

  Scenario: a non-call wrapped argument stops the chain
    Given timeout(base, 1) where base is an identifier
    Then the chain has one link

  Scenario: aliased and namespace-qualified wrappers
    Given import { retry as again } and import * as sch from '@better-effect/schedule'
    Then again(base) and sch.retry(base) are links named retry

  Scenario: a lookalike from another library is not a wrapper
    Given retry imported from 'other-lib'
    Then the chain is empty

  Scenario: a call without arguments
    Given timeout()
    Then the chain has one link and ends

  Scenario: identical keys for different wrapped ops
    Given timeout(retry(a, { times: 3 }), 100) and timeout(retry(b, { times: 3 }), 100)
    Then chainKey is equal

  Scenario: different keys for different options
    Given retry(a, { times: 3 }) and retry(a, { times: 4 })
    Then chainKey differs

  Scenario: key text
    Given timeout(retry(a, { times: 3 }), 1000)
    Then chainKey is "timeout(1000)>retry({ times: 3 })>·"
    And an empty chain has the key "·"

  Scenario: literal shapes (exported for suggest-extract)
    Given literals, plain templates, unary minus, arrays and plain-key objects of those
    Then isLiteralShape is true
    And an identifier, a call, a template with an expression, a shorthand, computed or spread property, a method and a non-node value give false

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { betterEffectNamespaces, betterEffectNames } from '../../src/kit/better-effect-imports.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  DEFAULT_WRAPPERS,
  chainKey,
  isLiteralShape,
  wrapperChain,
} from '../../src/kit/wrappers.ts';
import type { WrapperLink } from '../../src/kit/wrappers.ts';
import { nodeOf, parse } from '../support/parse.ts';

const IMPORTS = `import { timeout, shield, recover } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { traced } from '@better-effect/otel';
`;

function chainOf(code: string, imports = IMPORTS): { chain: readonly WrapperLink[]; text: string } {
  const full = `${imports}${code};`;
  const parsed = parse(full);
  const body = (parsed.program as unknown as { body: NodeRecord[] }).body;
  const statement = body[body.length - 1];
  const call = statement?.['expression'];
  if (typeof call !== 'object' || call === null) throw new Error('no call');
  return {
    chain: wrapperChain(
      call as NodeRecord,
      betterEffectNames(parsed.program),
      betterEffectNamespaces(parsed.program),
    ),
    text: full,
  };
}

function keyOf(code: string): string {
  const { chain, text } = chainOf(code);
  return chainKey(chain, { text });
}

describe('DEFAULT_WRAPPERS', () => {
  it('lists the wrapper exports per package', () => {
    expect(DEFAULT_WRAPPERS['core']).toEqual([
      'timeout',
      'shield',
      'provide',
      'recover',
      'map',
      'mapError',
      'tap',
      'orElse',
    ]);
    expect(DEFAULT_WRAPPERS['schedule']).toEqual(['retry', 'repeat']);
    expect(DEFAULT_WRAPPERS['cache']).toEqual(['memo']);
    expect(DEFAULT_WRAPPERS['otel']).toEqual(['traced']);
  });
});

describe('wrapperChain', () => {
  it('has one link at depth one', () => {
    const { chain } = chainOf('timeout(base(), 1000)');
    expect(chain.map((link) => link.name)).toEqual(['timeout']);
    expect(chain[0]?.opArgIndex).toBe(0);
    expect(chain[0]?.call['type']).toBe('CallExpression');
  });

  it('lists nested wrappers outermost first up to depth four', () => {
    const { chain } = chainOf('timeout(retry(recover(shield(base())), opts), 1000)');
    expect(chain.map((link) => link.name)).toEqual(['timeout', 'retry', 'recover', 'shield']);
  });

  it('reads the op of traced from the second argument', () => {
    const { chain } = chainOf(`traced('name', retry(base(), opts))`);
    expect(chain.map((link) => link.name)).toEqual(['traced', 'retry']);
    expect(chain[0]?.opArgIndex).toBe(1);
    expect(chain[1]?.opArgIndex).toBe(0);
  });

  it('stops at a call that is not a wrapper', () => {
    expect(chainOf('timeout(makeOp(), 1)').chain.map((link) => link.name)).toEqual(['timeout']);
    expect(chainOf('makeOp(timeout(base()))').chain).toEqual([]);
  });

  it('stops at a wrapped argument that is not a call', () => {
    expect(chainOf('timeout(base, 1)').chain).toHaveLength(1);
  });

  it('follows aliases and namespace members', () => {
    const aliased = chainOf(
      'again(base())',
      `import { retry as again } from '@better-effect/schedule';\n`,
    );
    expect(aliased.chain.map((link) => link.name)).toEqual(['retry']);
    const namespaced = chainOf(
      'sch.retry(base())',
      `import * as sch from '@better-effect/schedule';\n`,
    );
    expect(namespaced.chain.map((link) => link.name)).toEqual(['retry']);
  });

  it('ignores a lookalike from another library', () => {
    expect(chainOf('retry(base())', `import { retry } from 'other-lib';\n`).chain).toEqual([]);
  });

  it('handles a wrapper call without arguments', () => {
    expect(chainOf('timeout()').chain.map((link) => link.name)).toEqual(['timeout']);
  });
});

describe('chainKey', () => {
  it('is equal for different wrapped ops with the same options', () => {
    expect(keyOf('timeout(retry(a(), { times: 3 }), 100)')).toBe(
      keyOf('timeout(retry(b(), { times: 3 }), 100)'),
    );
  });

  it('differs for different options', () => {
    expect(keyOf('retry(a(), { times: 3 })')).not.toBe(keyOf('retry(a(), { times: 4 })'));
  });

  it('writes wrapper names, option texts and the wrapped op as a dot', () => {
    expect(keyOf('timeout(retry(a(), { times: 3 }), 1000)')).toBe(
      'timeout(1000)>retry({ times: 3 })>·',
    );
  });

  it('keys an empty chain as the wrapped op alone', () => {
    expect(chainKey([], { text: '' })).toBe('·');
  });
});

describe('isLiteralShape', () => {
  function shapeOf(code: string): boolean {
    const parsed = parse(`const x = ${code};`);
    const declarator = nodeOf(parsed, 'VariableDeclarator');
    return isLiteralShape((declarator as unknown as NodeRecord)['init']);
  }

  it('is true for literals, plain templates, unary, arrays and plain-key objects of those', () => {
    for (const code of [
      '1',
      "'a'",
      '`plain`',
      '-5',
      '[1, "a", [true]]',
      '{ times: 3, nested: { a: [1] } }',
    ]) {
      expect(shapeOf(code), code).toBe(true);
    }
  });

  it('is false for identifiers, calls, templates with expressions and unusual properties', () => {
    for (const code of [
      'id',
      'f()',
      '`a${b}`',
      '{ a }',
      '{ [k]: 1 }',
      '{ ...rest }',
      '{ m() {} }',
      '[a]',
    ]) {
      expect(shapeOf(code), code).toBe(false);
    }
  });

  it('is false for values that are not nodes (exceptional)', () => {
    expect(isLiteralShape(undefined)).toBe(false);
    expect(isLiteralShape(null)).toBe(false);
    expect(isLiteralShape('x')).toBe(false);
  });
});
