import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import type { OpContextAccess } from '../../src/kit/core-ops.ts';
import { noDurationStringRule } from '../../src/rules/no-duration-string.ts';
import { noNestedRunRule } from '../../src/rules/no-nested-run.ts';
import { lintWith, nodeOf, parse } from '../support/parse.ts';
import type { Parsed } from '../support/parse.ts';

type RootReader = (node: unknown) => NodeRecord | undefined;
type MemberReader = (callee: unknown, access: OpContextAccess, member: string) => boolean;
interface Dropped {
  readonly expression: NodeRecord;
  readonly call: NodeRecord;
}
type DroppedReader = (statement: NodeRecord) => Dropped | undefined;

const isRootReader = (value: unknown): value is RootReader => typeof value === 'function';
const isMemberReader = (value: unknown): value is MemberReader => typeof value === 'function';
const isDroppedReader = (value: unknown): value is DroppedReader => typeof value === 'function';

async function rootReader(): Promise<RootReader> {
  const found: unknown = Reflect.get(await import('../../src/kit/ast.ts'), 'rootIdentifier');
  if (!isRootReader(found)) throw new Error('src/kit/ast.ts exports no rootIdentifier');
  return found;
}

async function memberReader(name: string): Promise<MemberReader> {
  const found: unknown = Reflect.get(await import('../../src/kit/core-ops.ts'), name);
  if (!isMemberReader(found)) throw new Error(`src/kit/core-ops.ts exports no ${name}`);
  return found;
}

async function memberReaders(): Promise<readonly [MemberReader, MemberReader]> {
  return [await memberReader('namesContextMember'), await memberReader('isContextCallee')];
}

async function droppedReader(): Promise<DroppedReader> {
  const found: unknown = Reflect.get(await import('../../src/kit/call-shapes.ts'), 'droppedCallOf');
  if (!isDroppedReader(found)) throw new Error('src/kit/call-shapes.ts exports no droppedCallOf');
  return found;
}

const record = (parsed: Parsed, type: string, text: string): NodeRecord =>
  asRecord(nodeOf(parsed, type, text));

const BOUND: OpContextAccess = { kind: 'destructured', name: 'step', text: 'step' };
const MEMBER: OpContextAccess = { kind: 'member', name: 'ctx', text: 'ctx.use' };

describe('rootIdentifier', () => {
  it('[RI-01] the root identifier of a chain, a call and a name is found', async () => {
    const rootIdentifier = await rootReader();
    const parsed = parse('a.b(c).d; make(); plain;');
    const nameOf = (type: string, text: string): unknown =>
      rootIdentifier(record(parsed, type, text))?.['name'];
    expect(nameOf('MemberExpression', 'a.b(c).d')).toBe('a');
    expect(nameOf('CallExpression', 'make()')).toBe('make');
    expect(nameOf('Identifier', 'plain')).toBe('plain');
  });

  it('[RI-02] a chain that starts with something else has no root identifier (invalid)', async () => {
    const rootIdentifier = await rootReader();
    const parsed = parse("this.x(); 'text'.trim(); [1].map(g);");
    for (const text of ['this.x()', "'text'.trim()", '[1].map(g)']) {
      expect(rootIdentifier(record(parsed, 'CallExpression', text)), text).toBeUndefined();
    }
  });

  it('[RI-03] a missing or malformed node has no root identifier (exceptional)', async () => {
    const rootIdentifier = await rootReader();
    for (const node of [undefined, null, {}, { type: 'CallExpression' }]) {
      expect(rootIdentifier(node)).toBeUndefined();
    }
  });
});

describe('namesContextMember and isContextCallee', () => {
  const CODE = 'step(a); ctx.use(b); ctx[use](c);';

  it('[CM-01] a destructured binding and a plain member name the context member, a computed one only loosely', async () => {
    const [loose, strict] = await memberReaders();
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

  it('[CM-02] other names, objects and members do not name the context member (invalid)', async () => {
    const readers = await memberReaders();
    const parsed = parse("other; ctx.sleep; x.use; ctx['use']; ctx.step;");
    const cases: readonly (readonly [NodeRecord, OpContextAccess])[] = [
      [record(parsed, 'Identifier', 'other'), BOUND],
      [record(parsed, 'MemberExpression', 'ctx.sleep'), MEMBER],
      [record(parsed, 'MemberExpression', 'x.use'), MEMBER],
      [record(parsed, 'MemberExpression', "ctx['use']"), MEMBER],
      [record(parsed, 'MemberExpression', 'ctx.step'), BOUND],
    ];
    for (const [callee, access] of cases) {
      expect(readers.map((reads) => reads(callee, access, 'use'))).toStrictEqual([false, false]);
    }
  });

  it('[CM-03] a missing or malformed callee names nothing (exceptional)', async () => {
    const readers = await memberReaders();
    for (const callee of [undefined, null, {}, { type: 'MemberExpression' }]) {
      for (const access of [BOUND, MEMBER]) {
        expect(readers.map((reads) => reads(callee, access, 'use'))).toStrictEqual([false, false]);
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

  it('[CM-05] [regression] no-nested-run still reports a namespace run when the namespace is redeclared', () => {
    const code = [
      "import { op } from '@better-effect/core';",
      "import * as core from '@better-effect/core';",
      'export const outer = op()(async ({ other }) => { const core = other; await core.run(sub); });',
    ].join('\n');
    expect(reportsOf(lintWith(noNestedRunRule, code))).toStrictEqual(['nestedRun']);
  });
});

describe('droppedCallOf', () => {
  const statementOf = (code: string): NodeRecord =>
    record(parse(code), 'ExpressionStatement', code);

  it('[DC-01] a statement drops a call, with or without "void"', async () => {
    const droppedCallOf = await droppedReader();
    const code = 'run(a); void run(b);';
    const parsed = parse(code);
    const textsOf = (statement: string): readonly (string | undefined)[] => {
      const found = droppedCallOf(record(parsed, 'ExpressionStatement', statement));
      return [found?.expression, found?.call].map((node) =>
        node === undefined ? undefined : code.slice(...(node['range'] as [number, number])),
      );
    };
    expect(textsOf('run(a);')).toStrictEqual(['run(a)', 'run(a)']);
    expect(textsOf('void run(b);')).toStrictEqual(['void run(b)', 'run(b)']);
  });

  it('[DC-02] other statements drop no call (invalid)', async () => {
    const droppedCallOf = await droppedReader();
    for (const code of ['value;', 'x = run(a);', 'await run(b);', 'void value;']) {
      expect(droppedCallOf(statementOf(code)), code).toBeUndefined();
    }
  });

  it('[DC-03] a malformed statement drops no call (exceptional)', async () => {
    const droppedCallOf = await droppedReader();
    const voided = { type: 'UnaryExpression', operator: 'void' };
    for (const statement of [{}, { expression: null }, { expression: voided }]) {
      expect(droppedCallOf(statement)).toBeUndefined();
    }
  });
});
