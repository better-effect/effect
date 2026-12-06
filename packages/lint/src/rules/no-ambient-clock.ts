import type { Context, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, opBodyAt } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { makeClassifier } from './no-ambient-clock/classify.ts';
import type { Classified } from './no-ambient-clock/classify.ts';
import { contextRewrite } from './no-ambient-clock/suggest.ts';
import type { FixBuilder } from './no-ambient-clock/suggest.ts';

/** The ambient time and random sources the rule reports inside an op body. */
export const AMBIENT_SOURCES: readonly AmbientSource[] = Object.freeze([
  'Date.now',
  'new Date',
  'setTimeout',
  'setInterval',
  'Math.random',
] as const);

/** One ambient source name. */
export type AmbientSource = 'Date.now' | 'new Date' | 'setTimeout' | 'setInterval' | 'Math.random';

/** Options of `no-ambient-clock`. */
export interface NoAmbientClockOptions {
  /** The sources to report; a custom list replaces the default (all). */
  readonly sources?: readonly AmbientSource[];
}

function reportAmbient(
  context: Context,
  node: NodeRecord,
  body: NodeRecord,
  found: Classified,
): void {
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
      : { suggest: [{ messageId: found.member === 'now' ? 'useNow' : 'useRandom', fix }] }),
  });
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
        const classify = makeClassifier(context);
        const visit = (node: NodeRecord): void => {
          const found = classify(node);
          const body = found === undefined ? undefined : opBodyAt(node, opNames);
          if (found !== undefined && body !== undefined && sources.includes(found.source)) {
            reportAmbient(context, node, body, found);
          }
          for (const child of childNodes(node)) visit(child);
        };
        visit(asRecord(program));
      },
    };
  },
});
