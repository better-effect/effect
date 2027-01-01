import type { Node } from '@oxlint/plugins';
import { asRecord, identifierName, isRecord } from '../kit/ast.ts';
import { effectMemberOf } from '../kit/call-shapes.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { isTestFile } from '../kit/test-file.ts';
import { guideURL } from '../mapping.ts';
import { containsLayerListProvide, isLayerListProvide } from './migrate-run/layer-list.ts';
import { provideCheck } from './migrate-run/provide-calls.ts';
import { runnerChecks } from './migrate-run/run-calls.ts';
import { createRunEnv, emptyRunState } from './migrate-run/run-env.ts';
import { countRunMaps } from './migrate-run/wire-hoist.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { reportPluginTests } from './migrate-run/plugin-tests.ts';

type Options = readonly [
  { readonly factoryMapImports: readonly string[]; readonly opImports: readonly string[] },
];
const DEFAULT_OPTIONS: Options = Object.freeze([
  Object.freeze({ factoryMapImports: Object.freeze([]), opImports: Object.freeze([]) }),
]);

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
        url: guideURL('running'),
      },
    },
    createOnce: (context) => {
      const state = emptyRunState();
      const env = createRunEnv(context, state);
      const runners = runnerChecks(env);
      const provide = provideCheck(env);

      const consumesOperand = (callee: unknown, use: ReturnType<typeof effectMemberOf>): boolean =>
        use?.module === 'Effect'
          ? use.member === 'provide' || runners.has(use.member)
          : identifierName(callee) === env.runName();

      const checkCall = (node: Node): void => {
        const record = asRecord(node);
        const callee = record['callee'];
        if (!isRecord(callee)) return;
        if (isLayerListProvide(context, record, state.bindings)) {
          context.report({ node, messageId: 'fallbackLayerList' });
          return;
        }
        const use = effectMemberOf(callee, state.bindings);
        if (
          consumesOperand(callee, use) &&
          containsLayerListProvide(context, record, state.bindings)
        ) {
          return;
        }
        if (provide(record)) return;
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
          if (!isProgramNode(program)) return;
          state.bindings = withTestingBindings(
            collectBindingsWithGlobals(context.sourceCode, program),
            program,
          );
          state.runMaps = countRunMaps(asRecord(program), env.runName());
          reportPluginTests(context, asRecord(program));
        },
        CallExpression: checkCall,
      };
    },
  }),
);
