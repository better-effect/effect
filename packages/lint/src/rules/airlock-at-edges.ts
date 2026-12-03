import type { Context, Node } from '@oxlint/plugins';
import { identifierName, isRecord, nameOrValueOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { visibleVariable } from '../kit/core-callee.ts';
import type { ScopeVariable } from '../kit/core-callee.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importsModule, isUnderRootDir } from '../kit/edges.ts';
import { keyName } from '../kit/failure-provenance.ts';
import { importDeclarations, scopeOf } from '../kit/imports.ts';
import { propertyKeyName } from '../kit/options.ts';
import { messagesOf } from '../catalogue.ts';

/** Package specifiers whose `airlock` export the rule judges. */
export const AIRLOCK_SOURCES: readonly string[] = ['@better-effect/core', '@better-effect/kernel'];

/** Project modules that export core's `airlock`, for relative imports of it. */
export const DEFAULT_AIRLOCK_MODULES: readonly string[] = [
  'packages/core/src/airlock',
  'packages/core/src/index',
];

/** Border folders, as directory paths from the project root; `*` stands for one segment. */
export const DEFAULT_BORDER_DIRS: readonly string[] = ['src/airlocks', 'packages/*/src/airlocks'];

/** Further directories (such as the kernel package) whose files may call `airlock`. */
export const DEFAULT_AIRLOCK_ALLOW_DIRS: readonly string[] = [];

/** Options of `airlock-at-edges`. */
export interface AirlockAtEdgesOptions {
  readonly borderDirs: readonly string[];
  readonly allowDirs: readonly string[];
  readonly airlockModules: readonly string[];
}

/** The options a project gets when it passes none. */
export const DEFAULT_AIRLOCK_AT_EDGES_OPTIONS: AirlockAtEdgesOptions = {
  borderDirs: DEFAULT_BORDER_DIRS,
  allowDirs: DEFAULT_AIRLOCK_ALLOW_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
};

const AIRLOCK = 'airlock';

/** The syntax around an expression that changes its type only. */
const TYPE_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
]);

/** What an expression stands for: core's `airlock`, or a namespace of a module that exports it. */
type Meaning = 'airlock' | 'module';

/** What reading the expressions of one file needs. */
interface FileReading {
  readonly context: Context;
  /** Local import name to what it stands for. */
  readonly imports: ReadonlyMap<string, Meaning>;
}

/** The variables whose initializer is being read, so that `const a = a` ends. */
type OpenVariables = ReadonlySet<ScopeVariable>;

function importMeaning(specifier: NodeRecord): Meaning | undefined {
  if (specifier['type'] === 'ImportNamespaceSpecifier') return 'module';
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type') {
    return undefined;
  }
  return nameOrValueOf(specifier['imported']) === AIRLOCK ? 'airlock' : undefined;
}

function bindingsOf(declaration: NodeRecord): readonly (readonly [string, Meaning])[] {
  const specifiers = declaration['specifiers'];
  if (!Array.isArray(specifiers)) return [];
  return (specifiers as readonly unknown[]).filter(isRecord).flatMap((specifier) => {
    const local = nameOrValueOf(specifier['local']);
    const meaning = importMeaning(specifier);
    return local === undefined || meaning === undefined ? [] : [[local, meaning] as const];
  });
}

/** The local names that the value imports of the program bind to `airlock` or to a module of it. */
function airlockImports(
  program: Node,
  exportsAirlock: (source: string) => boolean,
): ReadonlyMap<string, Meaning> {
  const declarations = importDeclarations(program).filter((declaration) => {
    const source = nameOrValueOf(declaration['source']);
    return declaration['importKind'] !== 'type' && source !== undefined && exportsAirlock(source);
  });
  return new Map(declarations.flatMap(bindingsOf));
}

/** True when the object pattern binds `name` to the `airlock` property. */
function takesAirlock(pattern: NodeRecord, name: string): boolean {
  const properties = pattern['properties'];
  if (pattern['type'] !== 'ObjectPattern' || !Array.isArray(properties)) return false;
  return (properties as readonly unknown[])
    .filter(isRecord)
    .some(
      (property) =>
        propertyKeyName(property) === AIRLOCK && identifierName(property['value']) === name,
    );
}

/** What `name` stands for when a `const` declares it. */
function constantMeaning(
  file: FileReading,
  definition: NodeRecord,
  name: string,
  open: OpenVariables,
): Meaning | undefined {
  const { parent, node } = definition;
  if (!isRecord(parent) || parent['kind'] !== 'const' || !isRecord(node)) return undefined;
  const target = node['id'];
  if (!isRecord(target)) return undefined;
  const meaning = meaningOf(file, node['init'], open);
  if (target['type'] === 'Identifier') return meaning;
  return meaning === 'module' && takesAirlock(target, name) ? 'airlock' : undefined;
}

function nameMeaning(
  file: FileReading,
  identifier: NodeRecord,
  open: OpenVariables,
): Meaning | undefined {
  const name = String(identifier['name']);
  const variable = visibleVariable(scopeOf(file.context, identifier), name);
  if (variable === undefined || open.has(variable)) return undefined;
  const definition = (variable.defs as readonly unknown[])
    .filter(isRecord)
    .find((candidate) => candidate['type'] === 'ImportBinding' || candidate['type'] === 'Variable');
  if (definition === undefined) return undefined;
  if (definition['type'] === 'ImportBinding') return file.imports.get(name);
  return constantMeaning(file, definition, name, new Set([...open, variable]));
}

/** What an expression stands for, followed through type syntax, `const` aliases and namespaces. */
function meaningOf(
  file: FileReading,
  expression: unknown,
  open: OpenVariables,
): Meaning | undefined {
  if (!isRecord(expression)) return undefined;
  const type = String(expression['type']);
  if (TYPE_WRAPPERS.has(type)) return meaningOf(file, expression['expression'], open);
  if (type === 'Identifier') return nameMeaning(file, expression, open);
  if (type !== 'MemberExpression' || keyName(expression) !== AIRLOCK) return undefined;
  return meaningOf(file, expression['object'], open) === 'module' ? 'airlock' : undefined;
}

/** Reports `airlock` calls outside a border folder and the kernel (DL-196). */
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
    let file: FileReading = { context, imports: new Map() };
    return {
      before(): void {
        [options] = readOptions<readonly [AirlockAtEdgesOptions]>(context, [
          DEFAULT_AIRLOCK_AT_EDGES_OPTIONS,
        ]);
        const dirs = [...options.borderDirs, ...options.allowDirs];
        exempt = isUnderRootDir(context.filename, context.cwd, dirs);
      },
      Program(node): void {
        const imports = airlockImports(
          node,
          (source) =>
            AIRLOCK_SOURCES.includes(source) ||
            importsModule(context.filename, context.cwd, source, options.airlockModules),
        );
        file = { context, imports };
      },
      CallExpression(node): void {
        if (exempt || meaningOf(file, node.callee, new Set()) !== 'airlock') return;
        context.report({
          node,
          messageId: 'airlockOutsideEdge',
          data: { borders: options.borderDirs.join(', ') },
        });
      },
    };
  },
});
