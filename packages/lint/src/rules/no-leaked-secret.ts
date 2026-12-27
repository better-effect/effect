import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  isBeCall,
} from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { matchesAnyGlob } from './no-leaked-secret/glob.ts';
import { isInSink, LOGGER_METHODS, taggedClassNames } from './no-leaked-secret/sinks.ts';
import type { SinkContext } from './no-leaked-secret/sinks.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_ALLOW_REVEAL_IN: readonly string[] = Object.freeze([]);

export const DEFAULT_SINKS: readonly string[] = Object.freeze([]);

export const DEFAULT_LOGGER_METHODS: readonly string[] = LOGGER_METHODS;

export interface NoLeakedSecretOptions {
  readonly allowRevealIn: readonly string[];
  readonly sinks: readonly string[];
}

export const DEFAULT_NO_LEAKED_SECRET_OPTIONS: NoLeakedSecretOptions = Object.freeze({
  allowRevealIn: DEFAULT_ALLOW_REVEAL_IN,
  sinks: DEFAULT_SINKS,
});

const STRING_LIST = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string' }),
} as const);

export const noLeakedSecretRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-leaked-secret',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: { allowRevealIn: STRING_LIST, sinks: STRING_LIST },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a revealed secret that reaches a log, string, span attribute or failure.',
      },
      messages: messagesOf('no-leaked-secret'),
    },
    defaultOptions: [DEFAULT_NO_LEAKED_SECRET_OPTIONS],
    createOnce: (context) => {
      let options: NoLeakedSecretOptions = DEFAULT_NO_LEAKED_SECRET_OPTIONS;
      let outside = false;
      let sink: SinkContext | undefined;
      let revealLocals: ReadonlySet<string> = new Set();

      return {
        before(): void {
          [options] = readOptions<readonly [NoLeakedSecretOptions]>(context, [
            DEFAULT_NO_LEAKED_SECRET_OPTIONS,
          ]);
          outside =
            options.allowRevealIn.length > 0 &&
            !matchesAnyGlob(context.filename, options.allowRevealIn);
          sink = undefined;
          revealLocals = new Set();
        },
        Program(program: Node): void {
          const names = betterEffectNames(program);
          const namespaces = betterEffectNamespaces(program);
          const locals = new Set<string>();
          for (const [local, entry] of names) {
            if (entry.pkg === 'config' && entry.name === 'reveal') locals.add(local);
          }
          revealLocals = locals;
          const tagged = taggedClassNames(program, names, namespaces);
          const loggerMethods = new Set([...LOGGER_METHODS, ...options.sinks]);
          sink = { host: context, names, namespaces, taggedClassNames: tagged, loggerMethods };
        },
        CallExpression(node: Node): void {
          if (sink === undefined) return;
          const call = asRecord(node);
          const callee = call['callee'];
          const isReveal =
            (isRecord(callee) &&
              callee['type'] === 'Identifier' &&
              revealLocals.has(String(callee['name']))) ||
            isBeCall(call, sink.names, sink.namespaces, 'config', 'reveal');
          if (!isReveal) return;
          if (isInSink(call, sink)) context.report({ node, messageId: 'leakedSecret' });
          else if (outside) context.report({ node, messageId: 'revealOutsideBoundary' });
        },
      };
    },
  }),
);
