import { eslintCompatPlugin } from '@oxlint/plugins';
import { findBorder, isInBorder } from '../kit/airlock-border.ts';
import type { Border } from '../kit/airlock-border.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isUnderRootDir } from '../kit/edges.ts';
import { BORDER_EXPORT_SOURCES, exportCallees } from '../kit/export-calls.ts';
import { messagesOf } from '../catalogue.ts';

export const AIRLOCK_SOURCES: readonly string[] = BORDER_EXPORT_SOURCES;

export const DEFAULT_AIRLOCK_MODULES: readonly string[] = Object.freeze([
  'packages/core/src/airlock',
  'packages/kernel/src/airlock',
  'packages/kernel/src/airlock-sync',
  'packages/core/src/index',
]);

export const DEFAULT_AIRLOCK_DIRS: readonly string[] = Object.freeze([]);

export const DEFAULT_AIRLOCK_ALLOW_DIRS: readonly string[] = Object.freeze([]);

export interface AirlockAtEdgesOptions {
  readonly airlockDirs: readonly string[];
  readonly allowDirs: readonly string[];
  readonly airlockModules: readonly string[];
}

export const DEFAULT_AIRLOCK_AT_EDGES_OPTIONS: AirlockAtEdgesOptions = Object.freeze({
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
  allowDirs: DEFAULT_AIRLOCK_ALLOW_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
});

const DOOR_NAMES: readonly string[] = Object.freeze(['airlock', 'airlockSync']);

function airlockAtEdges(): YagniRule {
  const rule = defineYagniRule({
    name: 'airlock-at-edges',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            airlockDirs: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description:
                'folders that are a border besides airlocks/ under the source root, relative to the lint working folder',
            },
            allowDirs: { type: 'array', items: { type: 'string', minLength: 1 } },
            airlockModules: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report airlock and airlockSync calls outside a border folder and the kernel.',
      },
      messages: messagesOf('airlock-at-edges'),
    },
    defaultOptions: [DEFAULT_AIRLOCK_AT_EDGES_OPTIONS],
    createOnce: (context) => {
      let options = DEFAULT_AIRLOCK_AT_EDGES_OPTIONS;
      let exempt = false;
      let border: Border | undefined;
      let doors: readonly ((callee: unknown) => boolean)[] = [];
      return {
        before(): void {
          [options] = readOptions<readonly [AirlockAtEdgesOptions]>(context, [
            DEFAULT_AIRLOCK_AT_EDGES_OPTIONS,
          ]);
          exempt = isUnderRootDir(context.filename, context.cwd, options.allowDirs);
          border = undefined;
        },
        Program(node): void {
          doors = DOOR_NAMES.map((name) =>
            exportCallees(context, node, { name, modules: options.airlockModules }),
          );
        },
        CallExpression(node): void {
          if (exempt || !doors.some((isDoor) => isDoor(node.callee))) return;
          border ??= findBorder(context.filename, context.cwd, options.airlockDirs);
          if (isInBorder(context.filename, context.cwd, border)) return;
          context.report(
            border.unreadable === undefined
              ? {
                  node,
                  messageId: 'airlockOutsideEdge',
                  data: { borders: border.borders.join(', ') },
                }
              : { node, messageId: 'borderConfigUnreadable', data: { ...border.unreadable } },
          );
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: 'airlock-at-edges' }, rules: { 'airlock-at-edges': rule } });
  return rule;
}

export const airlockAtEdgesRule: YagniRule = Object.freeze(airlockAtEdges());
