import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import {
  declaresErrorFactory,
  ERROR_FACTORY,
  importsErrorFactory,
  isErrorBaseCall,
} from './module-state-error-base.ts';
import { freezing, mayWrap, mayWrapDefault } from './module-state-fix.ts';
import {
  builtInCallee,
  builtInReference,
  FREEZE_CALLEE,
  isNode,
  keyOf,
  unwrap,
} from './module-state-syntax.ts';

export const MUTATING_REGEX_FLAGS: readonly string[] = Object.freeze(['g', 'y']);

export const READONLY_COLLECTION_TYPES: readonly string[] = Object.freeze([
  'ReadonlyMap',
  'ReadonlySet',
]);

export const COLLECTION_NAMES: readonly string[] = Object.freeze([
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

export const ANNOTATABLE_COLLECTION_NAMES: readonly string[] = Object.freeze(['Map', 'Set']);

export const FIX_COMMAND =
  '. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';

export const HAND_REPAIR =
  '. No mechanical fix applies here. If nothing changes the value, wrap it by hand. If this module changes it, create it inside the function, op or scope that changes it';

export const PLATFORM_OBJECT = 'Object';

export const SYMBOL_CALLEES: readonly string[] = Object.freeze(['Symbol', 'Symbol.for']);

export const VAR_CONTAINERS: readonly string[] = Object.freeze([
  'BlockStatement',
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'LabeledStatement',
  'SwitchStatement',
  'SwitchCase',
  'TryStatement',
  'CatchClause',
  'ExportNamedDeclaration',
]);

export const VAR_CONTAINER_KEYS: readonly string[] = Object.freeze([
  'body',
  'consequent',
  'alternate',
  'init',
  'left',
  'cases',
  'block',
  'handler',
  'finalizer',
  'declaration',
]);

export type ModuleStateMessageId =
  | 'moduleLet'
  | 'unfrozenLiteral'
  | 'mutableCollection'
  | 'statefulRegex'
  | 'unfrozenRegex'
  | 'unfrozenErrorBase'
  | 'opaqueValue';

type Reporter = (
  node: ESTree.Node,
  messageId: ModuleStateMessageId,
  wraps?: readonly ESTree.Node[],
) => void;

interface Walk {
  readonly context: Context;
  readonly fixable: boolean;
  readonly bound: ReadonlySet<string>;
  readonly errorFactory: boolean;
  readonly report: Reporter;
  readonly emit: Reporter;
}

function isCollectionNamed(node: ESTree.Node): node is ESTree.NewExpression {
  if (node.type !== 'NewExpression') return false;
  const callee = unwrap(node.callee);
  let name: string | undefined;
  if (callee.type === 'Identifier') name = callee.name;
  if (callee.type === 'MemberExpression') name = keyOf(callee);
  return name !== undefined && COLLECTION_NAMES.includes(name);
}

function hasReadOnlyType(annotation: ESTree.TSTypeAnnotation | null | undefined): boolean {
  const type = annotation?.typeAnnotation;
  return (
    type?.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    READONLY_COLLECTION_TYPES.includes(type.typeName.name)
  );
}

function isRegex(node: ESTree.Node): node is ESTree.RegExpLiteral {
  return node.type === 'Literal' && 'regex' in node && Boolean(node.regex);
}

function judgeRegex(
  node: ESTree.RegExpLiteral,
  walk: Walk,
  frozen: boolean,
  written: ESTree.Node = node,
): void {
  const { flags } = node.regex;
  if (MUTATING_REGEX_FLAGS.some((flag) => flags.includes(flag))) walk.report(node, 'statefulRegex');
  else if (!frozen) walk.report(node, 'unfrozenRegex', walk.fixable ? [written] : undefined);
}

function judgeNew(node: ESTree.NewExpression, walk: Walk, annotated: boolean): void {
  const name = builtInReference(node.callee, walk.bound);
  if (name === undefined || !COLLECTION_NAMES.includes(name)) walk.report(node, 'opaqueValue');
  else if (!annotated || !ANNOTATABLE_COLLECTION_NAMES.includes(name)) {
    walk.report(node, 'mutableCollection');
  }
}

function partsOf(
  literal: ESTree.ObjectExpression | ESTree.ArrayExpression,
): readonly ESTree.Node[] {
  const parts: readonly (ESTree.Node | null)[] =
    literal.type === 'ArrayExpression'
      ? literal.elements
      : literal.properties.map((property) =>
          property.type === 'SpreadElement' ? property : property.value,
        );
  return parts
    .filter((part) => part !== null)
    .map((part) => (part.type === 'SpreadElement' ? part.argument : part));
}

function judgeParts(literal: ESTree.ObjectExpression | ESTree.ArrayExpression, walk: Walk): void {
  for (const part of partsOf(literal)) {
    const value = unwrap(part);
    if (isRegex(value)) judgeRegex(value, walk, true);
    else judge(part, walk, false);
  }
}

function judgeUnfrozen(
  literal: ESTree.ObjectExpression | ESTree.ArrayExpression,
  walk: Walk,
  written: ESTree.Node,
): void {
  const nested: ESTree.Node[] = [];
  const covered: Walk = {
    ...walk,
    report: (node, messageId, wraps) => {
      if (messageId === 'statefulRegex' || isCollectionNamed(node)) walk.emit(node, messageId);
      else if (messageId === 'unfrozenLiteral') nested.push(...(wraps ?? []));
    },
  };
  for (const part of partsOf(literal)) judge(part, covered, false);
  walk.report(literal, 'unfrozenLiteral', walk.fixable ? [written, ...nested] : undefined);
}

function judgeFrozen(argument: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(argument);
  if (isCollectionNamed(node)) judgeNew(node, walk, annotated);
  else if (isRegex(node)) judgeRegex(node, walk, true);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeParts(node, walk);
  } else if (!['CallExpression', 'NewExpression', 'TaggedTemplateExpression'].includes(node.type)) {
    judge(node, walk, false);
  }
}

function judgeCall(node: ESTree.CallExpression, walk: Walk, annotated: boolean): void {
  const callee = builtInCallee(node.callee, walk.bound) ?? '';
  if (SYMBOL_CALLEES.includes(callee)) return;
  if (walk.fixable && walk.errorFactory && isErrorBaseCall(node)) {
    walk.report(node, 'unfrozenErrorBase', [node]);
    return;
  }
  const [argument, ...rest] = node.arguments;
  const freezes = callee === FREEZE_CALLEE && rest.length === 0;
  if (freezes && argument !== undefined && argument.type !== 'SpreadElement') {
    judgeFrozen(argument, walk, annotated);
  } else {
    walk.report(node, 'opaqueValue');
  }
}

function judgeStaticMember(member: ESTree.ClassElement, walk: Walk): void {
  if (member.type !== 'PropertyDefinition' && member.type !== 'AccessorProperty') return;
  if (!member.static || member.value === null) return;
  const fixed = member.type === 'PropertyDefinition' && member.readonly === true;
  judge(member.value, walk, fixed && hasReadOnlyType(member.typeAnnotation));
}

function judgeClass(node: ESTree.Class, walk: Walk): void {
  const own = node.type === 'ClassExpression' ? node.id?.name : undefined;
  const bound = own === undefined ? walk.bound : new Set([...walk.bound, own]);
  const inside: Walk = { ...walk, bound, report: walk.emit, fixable: false };
  for (const member of node.body.body) judgeStaticMember(member, inside);
}

function operandsOf(node: ESTree.Node): readonly ESTree.Node[] | undefined {
  if (node.type === 'UnaryExpression') return [node.argument];
  if (node.type === 'BinaryExpression' || node.type === 'LogicalExpression') {
    return [node.left, node.right];
  }
  if (node.type === 'ConditionalExpression') {
    return [node.test, node.consequent, node.alternate];
  }
  return undefined;
}

const PLAIN_FORMS: readonly string[] = Object.freeze([
  'Literal',
  'TemplateLiteral',
  'Identifier',
  'PrivateIdentifier',
  'MemberExpression',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

function judgeOperation(node: ESTree.Node, walk: Walk): void {
  const operands = operandsOf(node);
  if (operands !== undefined) for (const operand of operands) judge(operand, walk, false);
  else if (!PLAIN_FORMS.includes(node.type)) walk.report(node, 'opaqueValue');
}

function judge(value: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(value);
  if (isRegex(node)) judgeRegex(node, walk, false, value);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeUnfrozen(node, walk, value);
  } else if (node.type === 'NewExpression') judgeNew(node, walk, annotated);
  else if (node.type === 'CallExpression') judgeCall(node, walk, annotated);
  else if (node.type === 'ClassExpression') judgeClass(node, walk);
  else if (node.type === 'ChainExpression') judge(node.expression, walk, annotated);
  else judgeOperation(node, walk);
}

function moduleVarsOf(node: ESTree.Node): readonly ESTree.VariableDeclaration[] {
  if (node.type === 'VariableDeclaration') return node.kind === 'var' ? [node] : [];
  if (!VAR_CONTAINERS.includes(node.type)) return [];
  return VAR_CONTAINER_KEYS.flatMap((key) => {
    const value: unknown = Reflect.get(node, key);
    return [value].flat();
  })
    .filter(isNode)
    .flatMap(moduleVarsOf);
}

function namesOf(pattern: unknown): readonly string[] {
  if (!isNode(pattern)) return [];
  if (pattern.type === 'Identifier') return [pattern.name];
  if (pattern.type === 'ObjectPattern') {
    return pattern.properties.flatMap((property) =>
      namesOf(property.type === 'RestElement' ? property.argument : property.value),
    );
  }
  if (pattern.type === 'ArrayPattern') return pattern.elements.flatMap(namesOf);
  if (pattern.type === 'RestElement') return namesOf(pattern.argument);
  return pattern.type === 'AssignmentPattern' ? namesOf(pattern.left) : [];
}

function declaratorNames(declaration: ESTree.VariableDeclaration): readonly string[] {
  return declaration.declarations.flatMap((declarator) => namesOf(declarator.id));
}

function declarationOf(statement: ESTree.Node): ESTree.Node {
  const exported =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
      ? statement.declaration
      : null;
  return exported ?? statement;
}

const NAMED_DECLARATIONS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
]);

function boundNamesOf(statement: ESTree.Node): readonly string[] {
  const node = declarationOf(statement);
  if (node.type === 'ImportDeclaration') {
    return node.specifiers.map((specifier) => specifier.local.name);
  }
  if (node.type === 'VariableDeclaration') return declaratorNames(node);
  return NAMED_DECLARATIONS.includes(node.type) ? namesOf(Reflect.get(node, 'id')) : [];
}

function reportRebindable(program: ESTree.Program, context: Context): ReadonlySet<string> {
  const vars = program.body.flatMap(moduleVarsOf);
  const lets = program.body
    .map(declarationOf)
    .filter((node) => node.type === 'VariableDeclaration')
    .filter((node) => node.kind === 'let');
  for (const declaration of [...lets, ...vars]) {
    for (const node of declaration.declarations) context.report({ node, messageId: 'moduleLet' });
  }
  return new Set([...program.body.flatMap(boundNamesOf), ...vars.flatMap(declaratorNames)]);
}

function judgeConstants(declaration: ESTree.VariableDeclaration, walk: Walk): void {
  if (declaration.kind === 'let' || declaration.kind === 'var') return;
  for (const declarator of declaration.declarations) {
    const { id, init } = declarator;
    if (init === null) continue;
    const fixable = !walk.bound.has(PLATFORM_OBJECT) && mayWrap(declarator, walk.context);
    judge(
      init,
      { ...walk, fixable },
      id.type === 'Identifier' && hasReadOnlyType(id.typeAnnotation),
    );
  }
}

function approvesErrorFactory(program: ESTree.Program, context: Context): boolean {
  const binding = program.body.find((statement) => boundNamesOf(statement).includes(ERROR_FACTORY));
  return (
    binding !== undefined &&
    (importsErrorFactory(binding) || declaresErrorFactory(declarationOf(binding), context.filename))
  );
}

const VALUELESS_DEFAULTS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'TSInterfaceDeclaration',
]);

function judgeStatement(statement: ESTree.Node, walk: Walk): void {
  const node = declarationOf(statement);
  if (node.type === 'VariableDeclaration') judgeConstants(node, walk);
  else if (node.type === 'ClassDeclaration') judgeClass(node, walk);
  else if (
    statement.type === 'ExportDefaultDeclaration' &&
    !VALUELESS_DEFAULTS.includes(node.type)
  ) {
    const fixable = !walk.bound.has(PLATFORM_OBJECT) && mayWrapDefault(node, walk.context);
    judge(node, { ...walk, fixable }, false);
  }
}

const MESSAGES: Readonly<Record<ModuleStateMessageId, string>> = Object.freeze({
  moduleLet:
    'A module-level `let` or `var` holds state that every caller of this module shares. Fix: use `const` with an immutable value, or move the state into a function, an op or a scope',
  unfrozenLiteral:
    'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too{{ next }}',
  mutableCollection:
    'Any caller can change this module-level collection, and `Object.freeze` does not stop that. Fix: type a `Map` or `Set` as `ReadonlyMap` or `ReadonlySet` on a `const` or a `static readonly` field, or move the collection into a function, an op or a scope',
  statefulRegex:
    'A regular expression with the `g` or `y` flag keeps `lastIndex` between calls, and a frozen one throws. Fix: create it inside the function that uses it',
  unfrozenRegex:
    'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`{{ next }}',
  unfrozenErrorBase:
    'A module-level error base class can change. Fix: wrap the call in `Object.freeze`, keep the `NamedErrorConstructor` type on the const, and extend the const{{ next }}',
  opaqueValue:
    'Nothing shows that this module-level value is immutable. Fix: freeze the result with the built-in `Object.freeze`, keep the platform names unshadowed, or create the value inside a function, an op or a scope',
});

export const noModuleState: CreateOnceRule = {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: Object.freeze({ description: 'Require every module-level value to be immutable' }),
    schema: [
      {
        type: 'object',
        properties: {
          publicExports: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: MESSAGES,
  },
  createOnce(context) {
    return {
      Program(program): void {
        const emit: Reporter = (node, messageId, wraps) => {
          const data = { next: wraps === undefined ? HAND_REPAIR : FIX_COMMAND };
          if (wraps === undefined) context.report({ node, messageId, data });
          else context.report({ node, messageId, data, fix: (fixer) => freezing(fixer, wraps) });
        };
        const walk: Walk = {
          context,
          fixable: false,
          bound: reportRebindable(program, context),
          errorFactory: approvesErrorFactory(program, context),
          report: emit,
          emit,
        };
        for (const statement of program.body) judgeStatement(statement, walk);
      },
    };
  },
};
