import type { Node, Scope, Variable } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { coreNames, isFunctionNode, isOpBody, opBodyAt } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { importSources, isSingletonInit } from './no-ambient-deps/singletons.ts';

/** Names that may be read although they are ambient: none by default. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Global names that count as ambient. */
export const DEFAULT_GLOBALS: readonly string[] = ['process', 'console'];

/** Options of `no-ambient-deps`. */
export interface NoAmbientDepsOptions {
  /** Names that may be read; a given list replaces the default. */
  readonly allow: readonly string[];
  /** Global names that count as ambient; a given list replaces the default. */
  readonly globals: readonly string[];
}

/** Default options. */
export const DEFAULT_NO_AMBIENT_DEPS_OPTIONS: NoAmbientDepsOptions = {
  allow: DEFAULT_ALLOW,
  globals: DEFAULT_GLOBALS,
};

const NAME_LIST = { type: 'array', items: { type: 'string', minLength: 1 } } as const;

/** Reports an op body that reads a global or a module-level singleton instead of its deps. */
export const noAmbientDepsRule: YagniRule = defineYagniRule({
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
    messages: {
      ambientDep:
        'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: add it to the deps of the op and read it from `deps`.',
    },
  },
  defaultOptions: [DEFAULT_NO_AMBIENT_DEPS_OPTIONS],
  createOnce: (context) => {
    let names: CoreNames = new Map();
    let imports: ReadonlyMap<string, string> = new Map();
    let allow: ReadonlySet<string> = new Set(DEFAULT_ALLOW);
    let globals: ReadonlySet<string> = new Set(DEFAULT_GLOBALS);

    const variableNamed = (scope: Scope, name: string): Variable | undefined => {
      let current: Scope | null = scope;
      while (current !== null) {
        const found = current.set.get(name);
        if (found !== undefined) return found;
        current = current.upper;
      }
      return undefined;
    };

    /** `process.env`: the identifier is the object of a member read of `env`. */
    const isProcessEnv = (identifier: NodeRecord): boolean => {
      const parent = identifier['parent'];
      if (identifier['name'] !== 'process' || !isRecord(parent)) return false;
      if (parent['type'] !== 'MemberExpression' || parent['object'] !== identifier) return false;
      const property = parent['property'];
      if (!isRecord(property)) return false;
      return parent['computed'] === true ? property['value'] === 'env' : property['name'] === 'env';
    };

    /** A module-level `const` whose initialiser builds a singleton. */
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

    const checkBody = (fn: Node): void => {
      const record = asRecord(fn);
      if (!isFunctionNode(record) || !isOpBody(record, names)) return;
      if (opBodyAt(record, names) !== undefined) return;
      const reported = new Set<string>();
      for (const reference of context.sourceCode.getScope(
        fn as unknown as Parameters<typeof context.sourceCode.getScope>[0],
      ).through) {
        const identifier = reference.identifier as unknown as NodeRecord;
        const name = String(identifier['name']);
        const [start] = rangeOf(identifier);
        const key = String(start);
        if (reported.has(key) || allow.has(name)) continue;
        const variable = reference.resolved;
        const ambient =
          variable === null || variable.defs.length === 0
            ? globals.has(name) || isProcessEnv(identifier)
            : isModuleSingleton(variable);
        if (!ambient) continue;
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
});
