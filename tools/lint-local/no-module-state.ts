/**
 * `local/no-module-state`: a module-level value is shared by every caller of its module, so it must
 * be immutable (QG-04.2, owner decision Q24).
 *
 * Limits, by design: the rule reads syntax only. A call result inside `Object.freeze` is accepted as
 * written, because syntax cannot see inside it, and a type cast can get around a read-only type.
 */
import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';

/** Flags that make a regular expression keep `lastIndex` between calls. */
export const MUTATING_REGEX_FLAGS: readonly string[] = Object.freeze(['g', 'y']);

/** Type annotations under which a new `Map` or `Set` has no writer. */
export const READONLY_COLLECTION_TYPES: readonly string[] = Object.freeze([
  'ReadonlyMap',
  'ReadonlySet',
]);

/** The platform names the rule judges, bare or qualified by the global object. */
export const BUILT_IN_NAMES: readonly string[] = Object.freeze([
  'Object',
  'Symbol',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

/** The qualifier under which a platform name stays the platform name. */
export const GLOBAL_OBJECT_NAME = 'globalThis';

/** Class names of the platform collections. */
export const COLLECTION_NAMES: readonly string[] = Object.freeze([
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

/** Collections that a read-only annotation makes acceptable. */
export const ANNOTATABLE_COLLECTION_NAMES: readonly string[] = Object.freeze(['Map', 'Set']);

/** The platform call that freezes a value. */
export const FREEZE_CALLEE = 'Object.freeze';

/** Calls of the platform that give a primitive. */
export const SYMBOL_CALLEES: readonly string[] = Object.freeze(['Symbol', 'Symbol.for']);

/** Expression wrappers that change a type and never a value. */
export const TRANSPARENT_WRAPPERS: readonly string[] = Object.freeze([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
  'ParenthesizedExpression',
]);

/** Statements whose parts can hold a module-scoped `var`; functions and classes are not among them. */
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

/** The properties of those statements that lead to further statements. */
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
  | 'opaqueValue';

type Reporter = (node: ESTree.Node, messageId: ModuleStateMessageId) => void;

/** What the walk of one module-level value knows. */
interface Walk {
  /** Names that do not mean the platform value where the walk stands. */
  readonly bound: ReadonlySet<string>;
  readonly report: Reporter;
  /** The reporter of the rule, which a class inside an already reported literal gets back. */
  readonly emit: Reporter;
}

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function unwrap(node: ESTree.Node): ESTree.Node {
  const inner: unknown = TRANSPARENT_WRAPPERS.includes(node.type)
    ? Reflect.get(node, 'expression')
    : undefined;
  return isNode(inner) ? unwrap(inner) : node;
}

/** The property name of a member access, written as a name or as a string literal. */
function keyOf(member: ESTree.MemberExpression): string | undefined {
  const { property } = member;
  if (!member.computed) return property.type === 'Identifier' ? property.name : undefined;
  return property.type === 'Literal' && typeof property.value === 'string'
    ? property.value
    : undefined;
}

function isGlobalObject(node: ESTree.Node, bound: ReadonlySet<string>): boolean {
  const target = unwrap(node);
  return (
    target.type === 'Identifier' && target.name === GLOBAL_OBJECT_NAME && !bound.has(target.name)
  );
}

/** The platform name a node refers to, bare and unbound or qualified by an unbound global object. */
function builtInReference(node: ESTree.Node, bound: ReadonlySet<string>): string | undefined {
  const target = unwrap(node);
  let name: string | undefined;
  if (target.type === 'Identifier' && !bound.has(target.name)) name = target.name;
  if (target.type === 'MemberExpression' && isGlobalObject(target.object, bound)) {
    name = keyOf(target);
  }
  return name !== undefined && BUILT_IN_NAMES.includes(name) ? name : undefined;
}

/** The platform callee of a call: `Symbol`, `Symbol.for`, `Object.freeze` and the like. */
function builtInCallee(callee: ESTree.Node, bound: ReadonlySet<string>): string | undefined {
  const direct = builtInReference(callee, bound);
  if (direct !== undefined) return direct;
  const member = unwrap(callee);
  if (member.type !== 'MemberExpression') return undefined;
  const owner = builtInReference(member.object, bound);
  const key = keyOf(member);
  return owner === undefined || key === undefined ? undefined : `${owner}.${key}`;
}

/** Whether a node constructs something under the name of a platform collection. */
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

function judgeRegex(node: ESTree.RegExpLiteral, walk: Walk, frozen: boolean): void {
  const { flags } = node.regex;
  if (MUTATING_REGEX_FLAGS.some((flag) => flags.includes(flag))) walk.report(node, 'statefulRegex');
  else if (!frozen) walk.report(node, 'unfrozenRegex');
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

/** Judges what a frozen literal holds; only a regular expression gains from that freeze. */
function judgeParts(literal: ESTree.ObjectExpression | ESTree.ArrayExpression, walk: Walk): void {
  for (const part of partsOf(literal)) {
    const value = unwrap(part);
    if (isRegex(value)) judgeRegex(value, walk, true);
    else judge(value, walk, false);
  }
}

/**
 * Reports an unfrozen literal once. Of what it holds, only what a freeze of the literal would not
 * mend is reported with it: a collection, and a regular expression with `g` or `y`. A class inside it
 * is a module-level class already.
 */
function judgeUnfrozen(
  literal: ESTree.ObjectExpression | ESTree.ArrayExpression,
  walk: Walk,
): void {
  walk.report(literal, 'unfrozenLiteral');
  const covered: Walk = {
    ...walk,
    report: (node, messageId) => {
      if (messageId === 'statefulRegex' || isCollectionNamed(node)) walk.emit(node, messageId);
    },
  };
  for (const part of partsOf(literal)) judge(part, covered, false);
}

/** Judges the argument of a freeze. */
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
  // an accessor has a setter and a writable field can be replaced, whatever its type says
  const fixed = member.type === 'PropertyDefinition' && member.readonly === true;
  judge(member.value, walk, fixed && hasReadOnlyType(member.typeAnnotation));
}

/** Judges the static initializers of a module-level class; a class expression binds its own name. */
function judgeClass(node: ESTree.Class, walk: Walk): void {
  const own = node.type === 'ClassExpression' ? node.id?.name : undefined;
  const bound = own === undefined ? walk.bound : new Set([...walk.bound, own]);
  const inside: Walk = { bound, report: walk.emit, emit: walk.emit };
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

/** Forms that are immutable as they stand: primitives, references and functions. */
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

/** Judges one value; `annotated` says that it is the whole initializer of a read-only slot. */
function judge(value: ESTree.Node, walk: Walk, annotated: boolean): void {
  const node = unwrap(value);
  if (isRegex(node)) judgeRegex(node, walk, false);
  else if (node.type === 'ObjectExpression' || node.type === 'ArrayExpression') {
    judgeUnfrozen(node, walk);
  } else if (node.type === 'NewExpression') judgeNew(node, walk, annotated);
  else if (node.type === 'CallExpression') judgeCall(node, walk, annotated);
  else if (node.type === 'ClassExpression') judgeClass(node, walk);
  else if (node.type === 'ChainExpression') judge(node.expression, walk, annotated);
  else judgeOperation(node, walk);
}

/** Every `var` declaration that belongs to the module scope, at any depth. */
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

/** The statement itself, or the declaration an export statement wraps. */
function declarationOf(statement: ESTree.Node): ESTree.Node {
  const exported =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
      ? statement.declaration
      : null;
  return exported ?? statement;
}

/** Declarations whose `id` binds a name that can shadow a value; interfaces and type aliases do not. */
const NAMED_DECLARATIONS: readonly string[] = Object.freeze([
  'FunctionDeclaration',
  'TSDeclareFunction',
  'ClassDeclaration',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
]);

/** The names one top-level statement binds, without the `var` names of nested statements. */
function boundNamesOf(statement: ESTree.Node): readonly string[] {
  const node = declarationOf(statement);
  if (node.type === 'ImportDeclaration') {
    return node.specifiers.map((specifier) => specifier.local.name);
  }
  if (node.type === 'VariableDeclaration') return declaratorNames(node);
  return NAMED_DECLARATIONS.includes(node.type) ? namesOf(Reflect.get(node, 'id')) : [];
}

/** Reports every top-level `let` and module-scoped `var`, and gives the names the module binds. */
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
  for (const { id, init } of declaration.declarations) {
    if (init === null) continue;
    judge(init, walk, id.type === 'Identifier' && hasReadOnlyType(id.typeAnnotation));
  }
}

/** Declarations of a default export that hold no value of their own. */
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
    judge(node, walk, false);
  }
}

export const noModuleState: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Require every module-level value to be immutable' },
    schema: [],
    messages: {
      moduleLet:
        'A module-level `let` or `var` holds state that every caller of this module shares. Fix: use `const` with an immutable value, or move the state into a function, an op or a scope',
      unfrozenLiteral:
        'Any caller can change this module-level object or array. Fix: wrap it in `Object.freeze`, and each nested literal too',
      mutableCollection:
        'Any caller can change this module-level collection, and `Object.freeze` does not stop that. Fix: type a `Map` or `Set` as `ReadonlyMap` or `ReadonlySet` on a `const` or a `static readonly` field, or move the collection into a function, an op or a scope',
      statefulRegex:
        'A regular expression with the `g` or `y` flag keeps `lastIndex` between calls, and a frozen one throws. Fix: create it inside the function that uses it',
      unfrozenRegex:
        'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`',
      opaqueValue:
        'Nothing shows that this module-level value is immutable. Fix: freeze the result with the built-in `Object.freeze`, keep the platform names unshadowed, or create the value inside a function, an op or a scope',
    },
  },
  createOnce(context) {
    return {
      Program(program): void {
        const emit: Reporter = (node, messageId) => {
          context.report({ node, messageId });
        };
        const walk: Walk = { bound: reportRebindable(program, context), report: emit, emit };
        for (const statement of program.body) judgeStatement(statement, walk);
      },
    };
  },
};
