import type { Node, Variable } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreNames, isFunctionNode, isOpBody, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { importSources, variableNamed } from '../kit/imports.ts';
import { scopeAt } from '../kit/node-guards.ts';
import { isSingletonInit } from './no-ambient-deps/singletons.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_ALLOW: readonly string[] = Object.freeze([]);

export const DEFAULT_GLOBALS: readonly string[] = Object.freeze(['process', 'console']);

export interface NoAmbientDepsOptions {
  readonly allow: readonly string[];
  readonly globals: readonly string[];
}

export const DEFAULT_NO_AMBIENT_DEPS_OPTIONS: NoAmbientDepsOptions = Object.freeze({
  allow: DEFAULT_ALLOW,
  globals: DEFAULT_GLOBALS,
});

const NAME_LIST = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string', minLength: 1 }),
} as const);

export const noAmbientDepsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-ambient-deps',
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: { allow: NAME_LIST, globals: NAME_LIST },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report an op that reads a global or module-level singleton instead of its deps.',
      },
      messages: messagesOf('no-ambient-deps'),
    },
    defaultOptions: [DEFAULT_NO_AMBIENT_DEPS_OPTIONS],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let imports: ReadonlyMap<string, string> = new Map();
      let allow: ReadonlySet<string> = new Set(DEFAULT_ALLOW);
      let globals: ReadonlySet<string> = new Set(DEFAULT_GLOBALS);

      const isProcessEnv = (identifier: NodeRecord): boolean => {
        const parent = identifier['parent'];
        if (identifier['name'] !== 'process' || !isRecord(parent)) return false;
        if (parent['type'] !== 'MemberExpression' || parent['object'] !== identifier) return false;
        const property = parent['property'];
        if (!isRecord(property)) return false;
        return parent['computed'] === true
          ? property['value'] === 'env'
          : property['name'] === 'env';
      };

      const isModuleSingleton = (variable: Variable): boolean => {
        if (variable.scope.type !== 'module' && variable.scope.type !== 'global') return false;
        const declarator: unknown = variable.defs[0]?.node;
        if (!isRecord(declarator) || declarator['type'] !== 'VariableDeclarator') return false;
        const declaration = declarator['parent'];
        if (!isRecord(declaration) || declaration['kind'] !== 'const') return false;
        return isSingletonInit(declarator['init'], imports, (name) => {
          const declared = variableNamed(variable.scope, name);
          return declared !== undefined && declared.defs.length > 0;
        });
      };

      const isAmbient = (
        variable: Variable | null,
        identifier: NodeRecord,
        name: string,
      ): boolean =>
        variable === null || variable.defs.length === 0
          ? globals.has(name) || isProcessEnv(identifier)
          : isModuleSingleton(variable);

      const checkBody = (fn: Node): void => {
        const record = asRecord(fn);
        if (!isFunctionNode(record) || !isOpBody(record, names)) return;
        if (opBodyAt(record, names) !== undefined) return;
        const reported = new Set<string>();
        const scope = scopeAt(context.sourceCode, fn);
        if (scope === null) return;
        for (const reference of scope.through) {
          const identifier = asRecord(reference.identifier);
          const name = String(identifier['name']);
          const [start] = rangeOf(identifier);
          const key = String(start);
          if (reported.has(key) || allow.has(name)) continue;
          if (!isAmbient(reference.resolved, identifier, name)) continue;
          reported.add(key);
          context.report({ node: asNode(identifier), messageId: 'ambientDep', data: { name } });
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [NoAmbientDepsOptions]>(context, [
            DEFAULT_NO_AMBIENT_DEPS_OPTIONS,
          ]);
          allow = new Set(options.allow);
          globals = new Set(options.globals);
        },
        Program(program: Node): void {
          names = coreNames(program);
          imports = importSources(program);
        },
        ArrowFunctionExpression: checkBody,
        FunctionExpression: checkBody,
      };
    },
  }),
);
