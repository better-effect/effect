import type { Node } from '@oxlint/plugins';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';
import {
  createRawCallFinder,
  DEFAULT_RAW_CALL_OPTIONS,
  RAW_CALL_OPTIONS_SCHEMA,
} from './no-raw-library-call/raw-call-finder.ts';
import type { RawCallOptions } from './no-raw-library-call/raw-call-finder.ts';

export { DEFAULT_AIRLOCK_DIRS, DEFAULT_ALLOW } from './no-raw-library-call/raw-call-finder.ts';

const createNoRawLibraryCallRule = (): YagniRule =>
  defineYagniRule({
    name: 'no-raw-library-call',
    meta: {
      type: 'problem',
      schema: [RAW_CALL_OPTIONS_SCHEMA],
      docs: {
        description: 'Report awaited npm promises in an op body that do not go through an airlock.',
      },
      messages: messagesOf('no-raw-library-call'),
    },
    defaultOptions: [DEFAULT_RAW_CALL_OPTIONS],
    createOnce: (context) => {
      const rawCalls = createRawCallFinder(context);

      return {
        before(): void {
          const [given] = readOptions<readonly [RawCallOptions]>(context, [
            DEFAULT_RAW_CALL_OPTIONS,
          ]);
          rawCalls.configure(given);
        },
        Program(program: Node): void {
          rawCalls.read(program);
        },
        CallExpression(node: Node): void {
          if (rawCalls.reports(node)) context.report({ node, messageId: 'rawLibraryCall' });
        },
      };
    },
  });

export const noRawLibraryCallRule: YagniRule = Object.freeze(
  withEslintCreate('no-raw-library-call', createNoRawLibraryCallRule()),
);
