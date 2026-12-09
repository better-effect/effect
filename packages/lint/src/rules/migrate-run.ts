import type { ESTree, Node } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../kit/call-shapes.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { isTestFile } from '../kit/test-file.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { provideCheck } from './migrate-run/provide-calls.ts';
import { runnerChecks } from './migrate-run/run-calls.ts';
import { createRunEnv, emptyRunState } from './migrate-run/run-env.ts';
import { countRunMaps } from './migrate-run/wire-hoist.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
import { descendantsOf } from './migrate-services/edits.ts';

/** Names of the consts of a program initialised by `fakeClock(...)` or by a call `isClockLayer` accepts. */
function fakeClockNames(
  program: NodeRecord,
  fakeClockName: string,
  isClockLayer: (callee: NodeRecord) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of descendantsOf(program)) {
    const bound = calledDeclarator(node);
    if (bound === undefined) continue;
    if (identifierName(bound.callee) === fakeClockName || isClockLayer(bound.callee)) {
      names.add(bound.name);
    }
  }
  return names;
}

type Options = readonly [
  { readonly factoryMapImports: readonly string[]; readonly opImports: readonly string[] },
];
const DEFAULT_OPTIONS: Options = Object.freeze([
  Object.freeze({ factoryMapImports: Object.freeze([]), opImports: Object.freeze([]) }),
]);

/** Rewrites Effect run functions into `run` wrapped in `unwrap` where the caller relied on the rejection. */
export const migrateRunRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-run',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: {
            factoryMapImports: { type: 'array', items: { type: 'string' } },
            opImports: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Replace Effect run functions with run, wrapped in unwrap where the caller relied on the rejection.',
        url: guideUrl('running'),
      },
      messages: messagesOf('migrate-run'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const state = emptyRunState();
      const env = createRunEnv(context, state);
      const runners = runnerChecks(env);
      const provide = provideCheck(env);

      const checkCall = (node: Node): void => {
        const record = asRecord(node);
        if (!isRecord(record['callee'])) return;
        if (provide(record)) return;
        const use = effectMemberOf(record['callee'], state.bindings);
        if (use?.module === 'Effect') runners.get(use.member)?.(record);
      };

      return {
        before(): void {
          state.testFile = isTestFile(context.filename);
          const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
          state.hinted = new Set(options.factoryMapImports);
          state.hintedOps = new Set(options.opImports);
        },
        Program(program: Node): void {
          state.bindings = withTestingBindings(
            collectBindingsWithGlobals(context.sourceCode, program as unknown as ESTree.Program),
            program as unknown as ESTree.Program,
          );
          state.runMaps = countRunMaps(asRecord(program), env.runName());
          state.clockNames = fakeClockNames(
            asRecord(program),
            emittedName(context.sourceCode, 'fakeClock'),
            (callee) => isMember(effectMemberOf(callee, state.bindings), 'TestClock', 'layer'),
          );
        },
        CallExpression: checkCall,
      };
    },
  }),
);
