import type { Context, ESTree } from '@oxlint/plugins';
import { FREEZE_CALLEE, TRANSPARENT_WRAPPERS, isNode, keyOf } from './module-state-syntax.ts';

export const WRITING_METHODS: readonly string[] = Object.freeze([
  'compile',
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
]);

export const WRITING_CALLEES: readonly string[] = Object.freeze([
  'Object.assign',
  'Object.defineProperties',
  'Object.defineProperty',
  'Object.setPrototypeOf',
  'Reflect.defineProperty',
  'Reflect.deleteProperty',
  'Reflect.set',
  'Reflect.setPrototypeOf',
]);

export const PASSING_PARENTS: readonly string[] = Object.freeze([
  'AwaitExpression',
  'ChainExpression',
  'LogicalExpression',
  'SequenceExpression',
  'TSNonNullExpression',
]);

export const READING_PARENTS: readonly string[] = Object.freeze([
  'ArrowFunctionExpression',
  'BinaryExpression',
  'CallExpression',
  'ConditionalExpression',
  'DoWhileStatement',
  'ExportDefaultDeclaration',
  'ExportSpecifier',
  'ExpressionStatement',
  'ForInStatement',
  'ForStatement',
  'IfStatement',
  'MemberExpression',
  'NewExpression',
  'ReturnStatement',
  'SpreadElement',
  'SwitchCase',
  'SwitchStatement',
  'TemplateLiteral',
  'UnaryExpression',
  'WhileStatement',
  'YieldExpression',
]);

export const FUNCTION_FORMS: readonly string[] = Object.freeze([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

export const MUTABLE_LIST_ANNOTATIONS: readonly string[] = Object.freeze([
  'TSArrayType',
  'TSTupleType',
]);

export const MUTABLE_LIST_REFERENCE = 'Array';

export const READONLY_LIST_WRAPPER = 'Readonly';

export const THIS_PATTERN: Readonly<RegExp> = Object.freeze(/\bthis\b/u);

export const LITERAL_FORMS: readonly string[] = Object.freeze([
  'ArrayExpression',
  'ObjectExpression',
]);

export const PATTERN_HOLDERS: readonly string[] = Object.freeze([
  'ObjectPattern',
  'ArrayPattern',
  'Property',
  'AssignmentPattern',
  'RestElement',
]);

export const TARGET_KEYS: Readonly<Record<string, string>> = Object.freeze({
  AssignmentExpression: 'left',
  AssignmentPattern: 'left',
  ForInStatement: 'left',
  ForOfStatement: 'left',
  Property: 'value',
  RestElement: 'argument',
  UpdateExpression: 'argument',
  UnaryExpression: 'argument',
});

interface Carrier {
  readonly declaring: ESTree.Node;
  readonly deep: boolean;
  readonly within?: ESTree.Node;
}

interface Flow {
  readonly context: Context;
  readonly seen: Set<string>;
}

interface Site {
  readonly node: ESTree.Node;
  readonly parent: ESTree.Node;
  readonly steps: number;
  readonly deep: boolean;
  readonly flow: Flow;
}

type Selection = 'keeps' | 'selects' | undefined;

function reaches(objectSteps: number, deep: boolean): boolean {
  return objectSteps >= (deep ? 1 : 0);
}

function calleeName(callee: ESTree.Node): string | undefined {
  if (callee.type !== 'MemberExpression' || callee.object.type !== 'Identifier') return undefined;
  const key = keyOf(callee);
  return key === undefined ? undefined : `${callee.object.name}.${key}`;
}

function isFreezeOf(parent: ESTree.Node, node: ESTree.Node): boolean {
  return (
    parent.type === 'CallExpression' &&
    parent.arguments.length === 1 &&
    parent.arguments[0] === node &&
    calleeName(parent.callee) === FREEZE_CALLEE
  );
}

function keepsValue(parent: ESTree.Node, node: ESTree.Node): boolean {
  if (parent.type === 'SequenceExpression') return parent.expressions.at(-1) === node;
  if (parent.type === 'ConditionalExpression') return parent.test !== node;
  return (
    TRANSPARENT_WRAPPERS.includes(parent.type) ||
    PASSING_PARENTS.includes(parent.type) ||
    isFreezeOf(parent, node)
  );
}

function selection(node: ESTree.Node): Selection {
  const { parent } = node;
  if (parent === null) return undefined;
  if (keepsValue(parent, node)) return 'keeps';
  return parent.type === 'MemberExpression' && parent.object === node ? 'selects' : undefined;
}

function siteOf(start: ESTree.Node, deep: boolean, flow: Flow): Site | undefined {
  let node = start;
  let steps = 0;
  let next = selection(node);
  while (next !== undefined && node.parent !== null) {
    node = node.parent;
    steps += next === 'selects' ? 1 : 0;
    next = selection(node);
  }
  const { parent } = node;
  return parent === null ? undefined : { node, parent, steps, deep, flow };
}

function isTargetOf(node: ESTree.Node, parent: ESTree.Node): boolean {
  if (parent.type === 'ArrayPattern') return true;
  if (parent.type === 'UnaryExpression') return parent.operator === 'delete';
  if (parent.type === 'Property' && parent.parent.type !== 'ObjectPattern') return false;
  const key = TARGET_KEYS[parent.type];
  return key !== undefined && Reflect.get(parent, key) === node;
}

function targetWrite({ node, parent, steps, deep }: Site): boolean | undefined {
  return isTargetOf(node, parent) ? reaches(steps - 1, deep) : undefined;
}

function isInlineFunction(node: ESTree.Node): boolean {
  return node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression';
}

function callbackWrite(call: ESTree.CallExpression, flow: Flow): boolean {
  return call.arguments
    .filter(isInlineFunction)
    .some((callback) => carriedWrite({ declaring: callback, deep: false }, flow));
}

function isWritingMethod(callee: ESTree.Node): boolean {
  const key = callee.type === 'MemberExpression' ? keyOf(callee) : undefined;
  return key !== undefined && WRITING_METHODS.includes(key);
}

function methodWrite({ node, parent, steps, deep, flow }: Site): boolean | undefined {
  if (parent.type !== 'CallExpression' || parent.callee !== node) return undefined;
  if (isWritingMethod(node)) return reaches(steps - 1, deep);
  return node.type === 'MemberExpression' && callbackWrite(parent, flow);
}

function argumentWrite({ node, parent, steps, deep }: Site): boolean | undefined {
  if (parent.type !== 'CallExpression' || parent.arguments[0] !== node) return undefined;
  const name = calleeName(parent.callee);
  return name !== undefined && WRITING_CALLEES.includes(name) ? reaches(steps, deep) : undefined;
}

function literalOf(node: ESTree.Node, parent: ESTree.Node): ESTree.Node | undefined {
  if (parent.type === 'ArrayExpression') return parent;
  if (parent.type === 'Property' && parent.value === node) {
    return parent.parent.type === 'ObjectExpression' ? parent.parent : undefined;
  }
  if (parent.type !== 'SpreadElement') return undefined;
  return LITERAL_FORMS.includes(parent.parent.type) ? parent.parent : undefined;
}

function holderWrite({ node, parent, flow }: Site): boolean | undefined {
  const literal = literalOf(node, parent);
  if (literal === undefined) return undefined;
  const site = siteOf(literal, true, flow);
  return site === undefined ? true : written(site);
}

function ownerOf(pattern: ESTree.Node): ESTree.Node | undefined {
  let node: ESTree.Node | null = pattern.parent;
  while (node !== null && PATTERN_HOLDERS.includes(node.type)) node = node.parent;
  if (node === null) return undefined;
  return node.type === 'VariableDeclarator' || FUNCTION_FORMS.includes(node.type)
    ? node
    : undefined;
}

function defaultWrite({ node, parent, steps, deep, flow }: Site): boolean | undefined {
  if (parent.type !== 'AssignmentPattern' || parent.right !== node) return undefined;
  const owner = ownerOf(parent);
  if (owner === undefined) return true;
  const plain = parent.left.type === 'Identifier' && steps === 0;
  return carriedWrite({ declaring: owner, deep: plain && deep, within: parent.left }, flow);
}

function bindingWrite(site: Site): boolean | undefined {
  const { node, parent, steps, deep, flow } = site;
  if (parent.type === 'VariableDeclarator' && parent.init === node) {
    const plain = parent.id.type === 'Identifier' && steps === 0;
    return carriedWrite({ declaring: parent, deep: plain && deep }, flow);
  }
  if (
    parent.type === 'ForOfStatement' &&
    parent.right === node &&
    parent.left.type === 'VariableDeclaration'
  ) {
    return carriedWrite({ declaring: parent.left, deep: false }, flow);
  }
  return defaultWrite(site);
}

function isRead({ node, parent }: Site): boolean {
  if (parent.type === 'ClassDeclaration' || parent.type === 'ClassExpression') {
    return parent.superClass === node;
  }
  if (parent.type === 'Property') return parent.value !== node;
  return READING_PARENTS.includes(parent.type) || parent.type.startsWith('TS');
}

function written(site: Site): boolean {
  return (
    targetWrite(site) ??
    methodWrite(site) ??
    argumentWrite(site) ??
    holderWrite(site) ??
    bindingWrite(site) ??
    !isRead(site)
  );
}

function within(inner: ESTree.Node, outer: ESTree.Node | undefined): boolean {
  return (
    outer === undefined || (outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1])
  );
}

function variablesOf(carrier: Carrier, flow: Flow) {
  const declared = flow.context.sourceCode.getDeclaredVariables(carrier.declaring);
  const parametersOnly = FUNCTION_FORMS.includes(carrier.declaring.type);
  return declared
    .filter((variable) => !parametersOnly || variable.defs.some((def) => def.type === 'Parameter'))
    .filter((variable) => variable.identifiers.some((id) => within(id, carrier.within)));
}

function keyOfCarrier({ declaring, deep, within: inside }: Carrier): string {
  return [declaring.range, inside?.range ?? [], deep].flat().join(':');
}

function carriedWrite(carrier: Carrier, flow: Flow): boolean {
  const key = keyOfCarrier(carrier);
  if (flow.seen.has(key)) return false;
  flow.seen.add(key);
  return variablesOf(carrier, flow).some((variable) =>
    variable.references
      .filter((reference) => !reference.init)
      .some((reference) => {
        const site = siteOf(reference.identifier, carrier.deep, flow);
        return site !== undefined && written(site);
      }),
  );
}

function descendantsOf(node: ESTree.Node): readonly ESTree.Node[] {
  const children = Object.entries(node)
    .filter(([key]) => key !== 'parent')
    .flatMap(([, value]): readonly unknown[] => (Array.isArray(value) ? value : [value]))
    .filter(isNode);
  return children.flatMap((child) => [child, ...descendantsOf(child)]);
}

function usesThis(value: ESTree.Node, context: Context): boolean {
  return descendantsOf(value).some(
    (node) =>
      node.type === 'FunctionExpression' && THIS_PATTERN.test(context.sourceCode.getText(node)),
  );
}

function isReferenceNamed(node: ESTree.Node, name: string): boolean {
  return (
    node.type === 'TSTypeReference' &&
    node.typeName.type === 'Identifier' &&
    node.typeName.name === name
  );
}

function isReadonlyHolder(node: ESTree.Node | null): boolean {
  if (node === null) return false;
  if (node.type === 'TSTypeOperator') return node.operator === 'readonly';
  if (node.type !== 'TSTypeParameterInstantiation') return false;
  return isReferenceNamed(node.parent, READONLY_LIST_WRAPPER);
}

function isMutableList(node: ESTree.Node): boolean {
  if (MUTABLE_LIST_ANNOTATIONS.includes(node.type)) return !isReadonlyHolder(node.parent);
  return isReferenceNamed(node, MUTABLE_LIST_REFERENCE);
}

function holdsMutableList(id: ESTree.BindingIdentifier): boolean {
  const type = id.typeAnnotation?.typeAnnotation;
  return type !== undefined && [type, ...descendantsOf(type)].some(isMutableList);
}

export function mayWrapDefault(value: ESTree.Node, context: Context): boolean {
  return !usesThis(value, context);
}

export function mayWrap(declarator: ESTree.VariableDeclarator, context: Context): boolean {
  const { id, init } = declarator;
  if (id.type !== 'Identifier' || init === null || holdsMutableList(id)) return false;
  return !usesThis(init, context);
}

export function isWritten(declarator: ESTree.VariableDeclarator, context: Context): boolean {
  return carriedWrite({ declaring: declarator, deep: false }, { context, seen: new Set() });
}
