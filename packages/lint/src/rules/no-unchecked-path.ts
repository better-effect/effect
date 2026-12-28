import type { Node } from '@oxlint/plugins';
import { asNode, asRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { pathArgumentsOf } from './no-unchecked-path/fs-calls.ts';
import { readingOf } from './no-unchecked-path/user-sources.ts';
import type { FileReading } from './no-unchecked-path/user-sources.ts';
import { sourceReaching } from './no-unchecked-path/value-flow.ts';

function check(reading: FileReading, call: NodeRecord): void {
  const found = pathArgumentsOf(reading, call);
  if (found === undefined) return;
  for (const argument of found.paths) {
    const source = sourceReaching(reading, argument);
    if (source === undefined) continue;
    reading.context.report({
      node: asNode(argument),
      messageId: 'uncheckedPath',
      data: { call: found.call, source },
    });
  }
}

export const noUncheckedPathRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unchecked-path',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a user-supplied value that reaches a path argument of fs.' },
      messages: messagesOf('no-unchecked-path'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let reading: FileReading | undefined;
      const onCallExpression = (node: Node): void => {
        if (reading === undefined) return;
        check(reading, asRecord(node));
      };
      return {
        Program(program: Node): void {
          reading = readingOf(context, program);
        },
        CallExpression: onCallExpression,
      };
    },
  }),
);
