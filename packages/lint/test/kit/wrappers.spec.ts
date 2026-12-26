import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { betterEffectNamespaces, betterEffectNames } from '../../src/kit/better-effect-imports.ts';
import { asRecord, isRecord, nodesOf } from '../../src/kit/ast.ts';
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
import { withSpan } from '@better-effect/opentelemetry';
`;

function chainOf(code: string, imports = IMPORTS): { chain: readonly WrapperLink[]; text: string } {
  const full = `${imports}${code};`;
  const parsed = parse(full);
  const body = nodesOf(asRecord(parsed.program)['body']);
  const statement = body.at(-1);
  const call = statement?.['expression'];
  assert(isRecord(call), 'no call');
  return {
    chain: wrapperChain(
      call,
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
    expect(DEFAULT_WRAPPERS['core']).toStrictEqual([
      'timeout',
      'shield',
      'provide',
      'recover',
      'map',
      'mapError',
      'tap',
      'orElse',
    ]);
    expect(DEFAULT_WRAPPERS['schedule']).toStrictEqual(['retry', 'repeat']);
    expect(DEFAULT_WRAPPERS['cache']).toStrictEqual(['memo']);
    expect(DEFAULT_WRAPPERS['opentelemetry']).toStrictEqual(['withSpan']);
  });

  it('[SPW-05] the default table has no row for the package otel', () => {
    expect(Object.keys(DEFAULT_WRAPPERS).toSorted()).toStrictEqual([
      'cache',
      'core',
      'opentelemetry',
      'schedule',
    ]);
  });
});

describe('wrapperChain', () => {
  it('has one link at depth one', () => {
    const { chain } = chainOf('timeout(base(), 1000)');
    expect(chain.map((link) => link.name)).toStrictEqual(['timeout']);
    expect(chain[0]?.opArgIndex).toBe(0);
    expect(chain[0]?.call['type']).toBe('CallExpression');
  });

  it('lists nested wrappers outermost first up to depth four', () => {
    const { chain } = chainOf('timeout(retry(recover(shield(base())), opts), 1000)');
    expect(chain.map((link) => link.name)).toStrictEqual(['timeout', 'retry', 'recover', 'shield']);
  });

  it('reads the op of withSpan from the second argument', () => {
    const { chain } = chainOf(`withSpan('name', retry(base(), opts))`);
    expect(chain.map((link) => link.name)).toStrictEqual(['withSpan', 'retry']);
    expect(chain[0]?.opArgIndex).toBe(1);
    expect(chain[1]?.opArgIndex).toBe(0);
  });

  it('stops at a call that is not a wrapper', () => {
    expect(chainOf('timeout(makeOp(), 1)').chain.map((link) => link.name)).toStrictEqual([
      'timeout',
    ]);
    expect(chainOf('makeOp(timeout(base()))').chain).toStrictEqual([]);
  });

  it('stops at a wrapped argument that is not a call', () => {
    expect(chainOf('timeout(base, 1)').chain).toHaveLength(1);
  });

  it('follows aliases and namespace members', () => {
    const aliased = chainOf(
      'again(base())',
      `import { retry as again } from '@better-effect/schedule';\n`,
    );
    expect(aliased.chain.map((link) => link.name)).toStrictEqual(['retry']);
    const namespaced = chainOf(
      'sch.retry(base())',
      `import * as sch from '@better-effect/schedule';\n`,
    );
    expect(namespaced.chain.map((link) => link.name)).toStrictEqual(['retry']);
  });

  it('ignores a lookalike from another library', () => {
    expect(chainOf('retry(base())', `import { retry } from 'other-lib';\n`).chain).toStrictEqual(
      [],
    );
  });

  it('handles a wrapper call without arguments', () => {
    expect(chainOf('timeout()').chain.map((link) => link.name)).toStrictEqual(['timeout']);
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
    return isLiteralShape(asRecord(declarator)['init']);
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
