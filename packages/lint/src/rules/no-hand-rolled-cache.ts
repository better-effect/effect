import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, descendantNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, coreNamespaces, enclosingFunction, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import {
  containsClockRead,
  memberReadsIn,
  memberReadsOutsideFunctions,
} from './no-hand-rolled-cache/reads.ts';
import type { MemberRead } from './no-hand-rolled-cache/reads.ts';

const RULE_NAME = 'no-hand-rolled-cache';

const COMPARISONS: ReadonlySet<string> = new Set(['<', '<=', '>', '>=']);

function isComparison(node: NodeRecord): boolean {
  return node['type'] === 'BinaryExpression' && COMPARISONS.has(String(node['operator']));
}

function returnedValues(fn: NodeRecord): readonly NodeRecord[] {
  const body = fn['body'];
  if (!isRecord(body)) return [];
  if (body['type'] !== 'BlockStatement') return [body];
  return descendantNodes(body).flatMap((node) => {
    const argument = node['argument'];
    const returns =
      node['type'] === 'ReturnStatement' && isRecord(argument) && enclosingFunction(node) === fn;
    return returns ? [argument] : [];
  });
}

function pairedRead(
  reads: readonly MemberRead[],
  returned: readonly MemberRead[],
): MemberRead | undefined {
  return reads.find((read) =>
    returned.some((other) => other.base === read.base && other.key !== read.key),
  );
}

function cacheRead(node: NodeRecord, names: CoreNames): MemberRead | undefined {
  const fn = enclosingFunction(node);
  if (fn === undefined || opBodyAt(node, names) === undefined) return undefined;
  const operands = [node['left'], node['right']].filter(isRecord);
  if (!operands.some(containsClockRead)) return undefined;
  return pairedRead(
    operands.flatMap(memberReadsIn),
    returnedValues(fn).flatMap(memberReadsOutsideFunctions),
  );
}

function check(context: Context, node: NodeRecord, names: CoreNames): void {
  if (!isComparison(node)) return;
  const found = cacheRead(node, names);
  if (found === undefined) return;
  context.report({
    node: asNode(node),
    messageId: 'handRolledCache',
    data: { entry: found.base, time: found.text },
  });
}

function createNoHandRolledCacheRule(): YagniRule {
  return defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'suggestion',
      schema: [],
      docs: {
        description:
          'Report a hand-written time-to-live cache in an op; memo from @better-effect/cache does this.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(program: Node): void {
        const names = coreNames(program);
        if (names.size === 0 && coreNamespaces(program).size === 0) return;
        const visit = (node: NodeRecord): void => {
          check(context, node, names);
          for (const child of childNodes(node)) visit(child);
        };
        visit(asRecord(program));
      },
    }),
  });
}

export const noHandRolledCacheRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, createNoHandRolledCacheRule()),
);
