import { describe, expect, it } from '@rstest/core';
import { asRecord, rangeOf, rootIdentifier } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { isContextCallee, namesContextMember } from '../../src/kit/core-ops.ts';
import type { OpContextAccess } from '../../src/kit/core-ops.ts';
import { noDurationStringRule } from '../../src/rules/no-duration-string.ts';
import { noNestedRunRule } from '../../src/rules/no-nested-run.ts';
import { lintWith, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';
import { droppedCallOf } from '../../src/kit/call-shapes.ts';

type MemberReader = (callee: unknown, access: OpContextAccess, member: string) => boolean;
const MEMBER_READERS: readonly [MemberReader, MemberReader] = [namesContextMember, isContextCallee];

const record = (parsed: Parsed, type: string, text: string): NodeRecord =>
  asRecord(nodeOf(parsed, type, text));

const BOUND: OpContextAccess = { kind: 'destructured', name: 'step', text: 'step' };
const MEMBER: OpContextAccess = { kind: 'member', name: 'ctx', text: 'ctx.use' };

describe('rootIdentifier', () => {
  it('[RI-01] the root identifier of a chain, a call and a name is found', () => {
    const parsed = parse('a.b(c).d; make(); plain;');
    const nameOf = (type: string, text: string): unknown =>
      rootIdentifier(record(parsed, type, text))?.['name'];
    expect(nameOf('MemberExpression', 'a.b(c).d')).toBe('a');
    expect(nameOf('CallExpression', 'make()')).toBe('make');
    expect(nameOf('Identifier', 'plain')).toBe('plain');
  });

  it('[RI-02] a chain that starts with something else has no root identifier (invalid)', () => {
    const parsed = parse("this.x(); 'text'.trim(); [1].map(g);");
    for (const text of ['this.x()', "'text'.trim()", '[1].map(g)']) {
      expect(rootIdentifier(record(parsed, 'CallExpression', text)), text).toBeUndefined();
    }
  });

  it('[RI-03] a missing or malformed node has no root identifier (exceptional)', () => {
    for (const node of [undefined, null, {}, { type: 'CallExpression' }]) {
      expect(rootIdentifier(node)).toBeUndefined();
    }
  });
});

describe('namesContextMember and isContextCallee', () => {
  const CODE = 'step(a); ctx.use(b); ctx[use](c);';

  it('[CM-01] a destructured binding and a plain member name the context member, a computed one only loosely', () => {
    const [loose, strict] = MEMBER_READERS;
    const parsed = parse(CODE);
    const binding = record(parsed, 'Identifier', 'step');
    const plain = record(parsed, 'MemberExpression', 'ctx.use');
    const computed = record(parsed, 'MemberExpression', 'ctx[use]');
    expect([loose(binding, BOUND, 'use'), strict(binding, BOUND, 'use')]).toStrictEqual([
      true,
      true,
    ]);
    expect([loose(plain, MEMBER, 'use'), strict(plain, MEMBER, 'use')]).toStrictEqual([true, true]);
    expect([loose(computed, MEMBER, 'use'), strict(computed, MEMBER, 'use')]).toStrictEqual([
      true,
      false,
    ]);
  });

  it('[CM-02] other names, objects and members do not name the context member (invalid)', () => {
    const parsed = parse("other; ctx.sleep; x.use; ctx['use']; ctx.step;");
    const cases: readonly (readonly [NodeRecord, OpContextAccess])[] = [
      [record(parsed, 'Identifier', 'other'), BOUND],
      [record(parsed, 'MemberExpression', 'ctx.sleep'), MEMBER],
      [record(parsed, 'MemberExpression', 'x.use'), MEMBER],
      [record(parsed, 'MemberExpression', "ctx['use']"), MEMBER],
      [record(parsed, 'MemberExpression', 'ctx.step'), BOUND],
    ];
    for (const [callee, access] of cases) {
      expect(MEMBER_READERS.map((reads) => reads(callee, access, 'use'))).toStrictEqual([
        false,
        false,
      ]);
    }
  });

  it('[CM-03] a missing or malformed callee names nothing (exceptional)', () => {
    for (const callee of [undefined, null, {}, { type: 'MemberExpression' }]) {
      for (const access of [BOUND, MEMBER]) {
        expect(MEMBER_READERS.map((reads) => reads(callee, access, 'use'))).toStrictEqual([
          false,
          false,
        ]);
      }
    }
  });
});

describe('the rules that read a callee in their own way', () => {
  const reportsOf = (messages: ReturnType<typeof lintWith>): readonly (string | undefined)[] =>
    messages.map((message) => message.messageId);

  it('[CM-04] [regression] no-duration-string still reports a context member read by a variable', () => {
    const code = [
      "import { op } from '@better-effect/core';",
      "export const wait = op()(async (ctx) => { await ctx[sleep]('5s'); });",
    ].join('\n');
    expect(reportsOf(lintWith(noDurationStringRule, code))).toStrictEqual(['durationString']);
  });

  it('[CM-05] no-nested-run reports a namespace run only where the namespace is not redeclared', () => {
    const code = [
      "import { op } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      'export const local = op()(async ({ other }) => { const core = other; await core.run(sub); });',
      'export const outer = op()(async () => { await core.run(sub); });',
    ].join('\n');
    const messages = lintWith(noNestedRunRule, code);
    expect(reportsOf(messages)).toStrictEqual(['nestedRun']);
    expect(messages.map(({ line }) => line)).toStrictEqual([4]);
  });
});

describe('droppedCallOf', () => {
  const statementOf = (code: string): NodeRecord =>
    record(parse(code), 'ExpressionStatement', code);

  it('[DC-01] a statement drops a call, with or without "void"', () => {
    const code = 'run(a); void run(b);';
    const parsed = parse(code);
    const textsOf = (statement: string): readonly (string | undefined)[] => {
      const found = droppedCallOf(record(parsed, 'ExpressionStatement', statement));
      return [found?.expression, found?.call].map((node) =>
        node === undefined ? undefined : code.slice(...rangeOf(node)),
      );
    };
    expect(textsOf('run(a);')).toStrictEqual(['run(a)', 'run(a)']);
    expect(textsOf('void run(b);')).toStrictEqual(['void run(b)', 'run(b)']);
  });

  it('[DC-02] other statements drop no call (invalid)', () => {
    for (const code of ['value;', 'x = run(a);', 'await run(b);', 'void value;']) {
      expect(droppedCallOf(statementOf(code)), code).toBeUndefined();
    }
  });

  it('[DC-03] a malformed statement drops no call (exceptional)', () => {
    const voided = { type: 'UnaryExpression', operator: 'void' };
    for (const statement of [{}, { expression: null }, { expression: voided }]) {
      expect(droppedCallOf(statement)).toBeUndefined();
    }
  });
});
