import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `allow` option: no package is exempt. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Default of the `airlockDirs` option: directory names that mark a module of airlocks. */
export const DEFAULT_AIRLOCK_DIRS: readonly string[] = ['airlocks'];

/**
 * Red stub (T-803 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row, whose placeholder id `found` becomes `rawThrowingCall`).
 */
export const noRawThrowingCallRule: YagniRule = defineYagniRule({
  name: 'no-raw-throwing-call',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          allow: { type: 'array', items: { type: 'string' } },
          airlockDirs: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Report third-party calls in an op body that do not go through an airlock.',
    },
    messages: {
      rawThrowingCall:
        "A third-party call inside an op does not go through an airlock, so its errors arrive untyped. Fix: Wrap it with the library's airlock, or create `airlocks/<lib>.ts`.",
    },
  },
  defaultOptions: [{ allow: DEFAULT_ALLOW, airlockDirs: DEFAULT_AIRLOCK_DIRS }],
  createOnce: () => ({}),
});
