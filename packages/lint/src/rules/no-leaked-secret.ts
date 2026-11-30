import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces, isBeCall } from '../kit/be-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { matchesAnyGlob } from './no-leaked-secret/glob.ts';
import { isInSink, LOGGER_METHODS, taggedClassNames } from './no-leaked-secret/sinks.ts';
import type { SinkContext } from './no-leaked-secret/sinks.ts';

/** Path globs of the boundary modules allowed to call `reveal`; empty means no restriction. */
export const DEFAULT_ALLOW_REVEAL_IN: readonly string[] = [];

/** Extra logger method names that count as sinks; empty by default. */
export const DEFAULT_SINKS: readonly string[] = [];

/** Logger method names that are always sinks. */
export const DEFAULT_LOGGER_METHODS: readonly string[] = LOGGER_METHODS;

/** Options of `no-leaked-secret`. */
export interface NoLeakedSecretOptions {
  /** Path globs of the modules that may call `reveal` (empty: no restriction). */
  readonly allowRevealIn: readonly string[];
  /** Extra logger method names, added to the default list. */
  readonly sinks: readonly string[];
}

/** Default options. */
export const DEFAULT_NO_LEAKED_SECRET_OPTIONS: NoLeakedSecretOptions = {
  allowRevealIn: DEFAULT_ALLOW_REVEAL_IN,
  sinks: DEFAULT_SINKS,
};

const STRING_LIST = { type: 'array', items: { type: 'string' } } as const;

/** Reports a revealed secret that reaches a log, template string, `JSON.stringify`, span attribute or failure. */
export const noLeakedSecretRule: YagniRule = defineYagniRule({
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
    messages: {
      leakedSecret:
        '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret. Fix: call `reveal` only at the last step, at the boundary that needs the raw value.',
      revealOutsideBoundary:
        '`reveal(...)` is called in a file that is not listed in `allowRevealIn`. Fix: move the call into one of the boundary modules.',
    },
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
        sink = { names, namespaces, taggedClassNames: tagged, loggerMethods };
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
});
