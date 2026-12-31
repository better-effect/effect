import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../../src/kit/call-shapes.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

function recordOf(parsed: Parsed, type: string, text?: string): NodeRecord {
  return asRecord(nodeOf(parsed, type, text));
}

function calleeOf(parsed: Parsed, text: string): unknown {
  return recordOf(parsed, 'CallExpression', text)['callee'];
}

describe('calledDeclarator', () => {
  it('gives the bound name and the callee of a declarator that binds a name to a call', () => {
    const parsed = parse('const clock = fakeClock();\nconst cache = Cache.make({});');
    const clock = calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'clock = fakeClock()'));
    expect(clock?.name).toBe('clock');
    expect(clock?.callee['type']).toBe('Identifier');
    const cache = calledDeclarator(
      recordOf(parsed, 'VariableDeclarator', 'cache = Cache.make({})'),
    );
    expect(cache?.name).toBe('cache');
    expect(cache?.callee['type']).toBe('MemberExpression');
  });

  it('gives undefined for other declarators and nodes', () => {
    const parsed = parse('const a = 1;\nconst { b } = make();\nlet c;\nmake();');
    expect(calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'a = 1'))).toBeUndefined();
    expect(
      calledDeclarator(recordOf(parsed, 'VariableDeclarator', '{ b } = make()')),
    ).toBeUndefined();
    expect(calledDeclarator(recordOf(parsed, 'VariableDeclarator', 'c'))).toBeUndefined();
    expect(calledDeclarator(recordOf(parsed, 'ExpressionStatement'))).toBeUndefined();
  });
});

describe('effectMemberOf and isMember', () => {
  it('resolves a member expression and an imported name to their Effect member', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        "import { gen as g } from 'effect/Effect';",
        'Effect.gen(f);',
        'g(f);',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    const member = effectMemberOf(calleeOf(parsed, 'Effect.gen(f)'), bindings);
    expect(member).toStrictEqual({ module: 'Effect', member: 'gen' });
    expect(effectMemberOf(calleeOf(parsed, 'g(f)'), bindings)).toStrictEqual(member);
    expect(isMember(member, 'Effect', 'gen')).toBe(true);
    expect(isMember(member, 'Effect', 'fn')).toBe(false);
    expect(isMember(member, 'Cache', 'gen')).toBe(false);
  });

  it('[CME-27] gives a pair for a literal key and undefined for what does not resolve', () => {
    const parsed = parse(
      ["import { Effect } from 'effect';", 'local(f);', "Effect['gen'](f);"].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(effectMemberOf(undefined, bindings)).toBeUndefined();
    expect(effectMemberOf('Effect.gen', bindings)).toBeUndefined();
    expect(effectMemberOf(calleeOf(parsed, 'local(f)'), bindings)).toBeUndefined();
    expect(effectMemberOf(calleeOf(parsed, "Effect['gen'](f)"), bindings)).toStrictEqual({
      module: 'Effect',
      member: 'gen',
    });
    expect(isMember(undefined, 'Effect', 'gen')).toBe(false);
  });
});
