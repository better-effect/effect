import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isUnderRootDir } from '../kit/edges.ts';
import { BORDER_EXPORT_SOURCES, exportCallees } from '../kit/export-calls.ts';
import { messagesOf } from '../catalogue.ts';

export const AIRLOCK_SOURCES: readonly string[] = BORDER_EXPORT_SOURCES;

export const DEFAULT_AIRLOCK_MODULES: readonly string[] = Object.freeze([
  'packages/core/src/airlock',
  'packages/kernel/src/airlock',
  'packages/core/src/index',
]);

export const DEFAULT_BORDER_DIRS: readonly string[] = Object.freeze([
  'src/airlocks',
  'packages/*/src/airlocks',
]);

export const DEFAULT_AIRLOCK_ALLOW_DIRS: readonly string[] = Object.freeze([]);

export interface AirlockAtEdgesOptions {
  readonly borderDirs: readonly string[];
  readonly allowDirs: readonly string[];
  readonly airlockModules: readonly string[];
}

export const DEFAULT_AIRLOCK_AT_EDGES_OPTIONS: AirlockAtEdgesOptions = Object.freeze({
  borderDirs: DEFAULT_BORDER_DIRS,
  allowDirs: DEFAULT_AIRLOCK_ALLOW_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
});

export const airlockAtEdgesRule: YagniRule = defineYagniRule({
  name: 'airlock-at-edges',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          borderDirs: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
          allowDirs: { type: 'array', items: { type: 'string', minLength: 1 } },
          airlockModules: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report airlock calls outside a border folder and the kernel.' },
    messages: messagesOf('airlock-at-edges'),
  },
  defaultOptions: [DEFAULT_AIRLOCK_AT_EDGES_OPTIONS],
  createOnce: (context) => {
    let options = DEFAULT_AIRLOCK_AT_EDGES_OPTIONS;
    let exempt = false;
    let isAirlock: (callee: unknown) => boolean = () => false;
    return {
      before(): void {
        [options] = readOptions<readonly [AirlockAtEdgesOptions]>(context, [
          DEFAULT_AIRLOCK_AT_EDGES_OPTIONS,
        ]);
        const dirs = [...options.borderDirs, ...options.allowDirs];
        exempt = isUnderRootDir(context.filename, context.cwd, dirs);
      },
      Program(node): void {
        isAirlock = exportCallees(context, node, {
          name: 'airlock',
          modules: options.airlockModules,
        });
      },
      CallExpression(node): void {
        if (exempt || !isAirlock(node.callee)) return;
        context.report({
          node,
          messageId: 'airlockOutsideEdge',
          data: { borders: options.borderDirs.join(', ') },
        });
      },
    };
  },
});
