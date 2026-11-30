import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { contextRewrite, declaredVariable } from './no-ambient-clock/suggest.ts';
import type { ClockMember, FixBuilder } from './no-ambient-clock/suggest.ts';

/** The ambient time and random sources the rule reports inside an op body. */
export const AMBIENT_SOURCES = [
  'Date.now',
  'new Date',
  'setTimeout',
  'setInterval',
  'Math.random',
] as const;

/** One ambient source name. */
export type AmbientSource = (typeof AMBIENT_SOURCES)[number];

/** Options of `no-ambient-clock`. */
export interface NoAmbientClockOptions {
  /** The sources to report; a custom list replaces the default (all). */
  readonly sources?: readonly AmbientSource[];
}

/** Reports ambient clock, timer and random use inside an op body . */
export const noAmbientClockRule: YagniRule = defineYagniRule({
  name: 'no-ambient-clock',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          sources: { type: 'array', items: { enum: [...AMBIENT_SOURCES] } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report Date.now, new Date, timers and Math.random inside an op body.' },
    messages: {
      ambientClock:
        '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests. Fix: Use `now()`, `await sleep(ms)` or `random()` from the op context',
      useNow:
        'The op context has a clock that tests can control. Fix: Use `now()` from the op context',
      useRandom:
        'The op context has a random source that tests can seed. Fix: Use `random()` from the op context',
    },
  },
  defaultOptions: [{ sources: AMBIENT_SOURCES }],
  createOnce: (context) => {
    let sources: readonly AmbientSource[] = AMBIENT_SOURCES;
    return {
      before(): void {
        const [options] = readOptions<readonly [NoAmbientClockOptions]>(context, [
          { sources: AMBIENT_SOURCES },
        ]);
        sources = options.sources ?? AMBIENT_SOURCES;
      },
      Program(program: Node): void {
        const opNames = coreNames(program);
        const scopeOf = (node: NodeRecord): ReturnType<Context['sourceCode']['getScope']> =>
          context.sourceCode.getScope(
            asNode(node) as Parameters<Context['sourceCode']['getScope']>[0],
          );
        const isGlobal = (name: unknown, at: NodeRecord): boolean =>
          typeof name === 'string' && declaredVariable(scopeOf(at), name) === undefined;
        const memberCall = (node: NodeRecord, object: string, property: string): boolean => {
          const callee = node['callee'];
          if (
            !isRecord(callee) ||
            callee['type'] !== 'MemberExpression' ||
            callee['computed'] === true
          ) {
            return false;
          }
          const target = callee['object'];
          const name = callee['property'];
          return (
            isRecord(target) &&
            target['type'] === 'Identifier' &&
            target['name'] === object &&
            isRecord(name) &&
            name['name'] === property &&
            isGlobal(object, node)
          );
        };
        const classify = (
          node: NodeRecord,
        ): { source: AmbientSource; member?: ClockMember; wrap?: boolean } | undefined => {
          if (node['type'] === 'NewExpression') {
            const callee = node['callee'];
            const args = node['arguments'];
            return isRecord(callee) &&
              callee['type'] === 'Identifier' &&
              callee['name'] === 'Date' &&
              Array.isArray(args) &&
              args.length === 0 &&
              isGlobal('Date', node)
              ? { source: 'new Date', member: 'now', wrap: true }
              : undefined;
          }
          if (node['type'] !== 'CallExpression') return undefined;
          if (memberCall(node, 'Date', 'now')) return { source: 'Date.now', member: 'now' };
          if (memberCall(node, 'Math', 'random'))
            return { source: 'Math.random', member: 'random' };
          const callee = node['callee'];
          if (isRecord(callee) && callee['type'] === 'Identifier') {
            for (const timer of ['setTimeout', 'setInterval'] as const) {
              if (callee['name'] === timer && isGlobal(timer, node)) return { source: timer };
            }
          }
          return undefined;
        };
        const visit = (node: NodeRecord): void => {
          const found = classify(node);
          const body = found === undefined ? undefined : opBodyAt(node, opNames);
          if (found !== undefined && body !== undefined && sources.includes(found.source)) {
            let fix: FixBuilder | undefined;
            if (found.member !== undefined) {
              fix = contextRewrite(context, node, body, found.member, (callText) =>
                found.wrap === true ? `new Date(${callText})` : callText,
              );
            }
            context.report({
              node: asNode(node),
              messageId: 'ambientClock',
              ...(fix === undefined || found.member === undefined
                ? {}
                : {
                    suggest: [{ messageId: found.member === 'now' ? 'useNow' : 'useRandom', fix }],
                  }),
            });
          }
          for (const child of childNodes(node)) visit(child);
        };
        visit(asRecord(program));
      },
    };
  },
});
