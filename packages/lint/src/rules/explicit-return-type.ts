import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import { exportedCandidates, nodesOf } from '../kit/exported-functions.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { insertReturnType, printedReturnType } from './explicit-return-type/annotation.ts';
import { coreImportNames, returnsCoreOp } from './explicit-return-type/core-calls.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_ONLY_OPS = false;

const RULE_NAME = 'explicit-return-type';

const createExplicitReturnTypeRule = (): YagniRule =>
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { onlyOps: { type: 'boolean' } },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Require a declared return type on exported functions and on the public methods of exported classes.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [{ onlyOps: DEFAULT_ONLY_OPS }],
    createOnce: (context) => {
      let onlyOps = DEFAULT_ONLY_OPS;
      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly onlyOps: boolean }]>(context, [
            { onlyOps: DEFAULT_ONLY_OPS },
          ]);
          onlyOps = options.onlyOps;
        },
        Program(program: Node): void {
          const body = nodesOf(asRecord(program)['body']);
          const names = onlyOps ? coreImportNames(program) : new Set<string>();
          const reported = new Set<NodeRecord>();
          for (const { fn, at } of exportedCandidates(body)) {
            if (reported.has(fn) || isRecord(fn['returnType'])) continue;
            if (onlyOps && !returnsCoreOp(fn, names)) continue;
            reported.add(fn);
            const services = getTypedServices(context);
            const type = services === undefined ? undefined : printedReturnType(services, fn);
            const fix =
              type === undefined ? undefined : insertReturnType(context.sourceCode, fn, type);
            context.report({
              node: asNode(at),
              messageId: 'missingReturnType',
              ...(fix === undefined ? {} : { suggest: [{ messageId: 'addReturnType', fix }] }),
            });
          }
        },
      };
    },
  });

const withEslintCreate = (rule: YagniRule): YagniRule => {
  eslintCompatPlugin({ rules: { [RULE_NAME]: rule } });
  return rule;
};

export const explicitReturnTypeRule: YagniRule = Object.freeze(
  withEslintCreate(createExplicitReturnTypeRule()),
);
