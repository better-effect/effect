import type { SourceCode } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import tseslint from 'typescript-eslint';
import { asNode } from '../../src/kit/ast.ts';
import { defineYagniRule } from '../../src/kit/create-rule.ts';
import { globalRoots, isWriteOnly, withConstAliases } from '../../src/kit/platform-globals.ts';
import type { GlobalRoot } from '../../src/kit/platform-globals.ts';
import { eslintMessages } from '../support/options.ts';

interface SeenRoot {
  readonly global: string;
  readonly type: unknown;
  readonly line: number;
  readonly writeOnly?: boolean;
  readonly references?: () => readonly number[];
}

function rootsOf(
  lines: readonly string[],
  describeRoot: (root: GlobalRoot, sourceCode: SourceCode) => Partial<SeenRoot> = () => ({}),
): readonly SeenRoot[] {
  const seen: SeenRoot[] = [];
  const probe = defineYagniRule({
    name: 'platform-globals-probe',
    meta: { type: 'problem', schema: [], messages: {} },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(): void {
        const { globalScope } = context.sourceCode.scopeManager;
        if (globalScope === null) return;
        for (const root of globalRoots(globalScope, new Set(['queueMicrotask']))) {
          seen.push({
            global: root.global,
            type: root.node['type'],
            line: asNode(root.node).loc.start.line,
            ...describeRoot(root, context.sourceCode),
          });
        }
      },
    }),
  });
  const messages = eslintMessages(
    { 'platform-globals-probe': probe },
    lines.join('\n'),
    'src/probe.ts',
    { parser: tseslint.parser },
  );
  expect(messages).toStrictEqual([]);
  return seen.toSorted((left, right) => left.line - right.line);
}

describe('platform globals', () => {
  it('[PG-01] a watched global is found by its bare name and as a member of a global holder', () => {
    expect(rootsOf(['queueMicrotask(run);', 'globalThis.queueMicrotask(run);'])).toStrictEqual([
      { global: 'queueMicrotask', type: 'Identifier', line: 1 },
      { global: 'queueMicrotask', type: 'MemberExpression', line: 2 },
    ]);
  });

  it('[PG-02] a name that the source binds as a value is not the global', () => {
    expect(rootsOf(['const queueMicrotask = 1; export const x = queueMicrotask;'])).toStrictEqual(
      [],
    );
  });

  it('[PG-03] a type declaration of the same name does not hide the global value', () => {
    expect(rootsOf(['interface queueMicrotask {}', 'queueMicrotask(run);'])).toStrictEqual([
      { global: 'queueMicrotask', type: 'Identifier', line: 2 },
    ]);
  });

  it('[PG-04] a global that is only assigned or deleted is write-only, a passed one is read', () => {
    const seen = rootsOf(
      [
        'globalThis.queueMicrotask = run;',
        'delete globalThis.queueMicrotask;',
        'use(globalThis.queueMicrotask);',
      ],
      (root) => ({ writeOnly: isWriteOnly(root.node) }),
    );

    expect(seen.map((root) => root.writeOnly)).toStrictEqual([true, true, false]);
  });

  it('[PG-11] [regression] a const name of a watched global adds no root of its own', () => {
    expect(rootsOf(['const schedule = queueMicrotask;', 'schedule(run);'])).toStrictEqual([
      { global: 'queueMicrotask', type: 'Identifier', line: 1 },
    ]);
  });

  it('[PG-12] the const aliases of a root are the root and each read of each name, without a parameter that hides one', () => {
    const seen = rootsOf(
      [
        'const first = queueMicrotask;',
        'const second = first;',
        'second(run);',
        'function read(second) { second(run); }',
      ],
      (root, sourceCode) => ({
        references: () =>
          withConstAliases(sourceCode, root.node).map((node) => asNode(node).loc.start.line),
      }),
    );

    expect(seen.map((root) => root.references?.())).toStrictEqual([[1, 2, 3]]);
  });
});
