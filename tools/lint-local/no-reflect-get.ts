import type { Context, CreateOnceRule, ESTree } from '@oxlint/plugins';
import { GLOBAL_OBJECT_NAME, keyOf, unwrap } from './module-state-syntax.ts';

type Scope = ReturnType<Context['sourceCode']['getScope']>;

export const PLATFORM_OBJECT_NAMES: readonly string[] = Object.freeze([
  'Object',
  'JSON',
  'Array',
  'Function',
  'Map',
  'Set',
]);

const TYPE_ONLY_DECLARATIONS: readonly string[] = Object.freeze([
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
]);

function bare(node: ESTree.Node): ESTree.Node {
  const inner = unwrap(node);
  return inner.type === 'ChainExpression' ? bare(inner.expression) : inner;
}

function staticKeyOf(member: ESTree.MemberExpression): string | undefined {
  if (!member.computed) return keyOf(member);
  const key = bare(member.property);
  if (key.type === 'TemplateLiteral') {
    return key.expressions.length === 0 ? (key.quasis[0]?.value.cooked ?? undefined) : undefined;
  }
  return key.type === 'Literal' && typeof key.value === 'string' ? key.value : undefined;
}

function isDeclared(scope: Scope | null, identifier: ESTree.Node): boolean {
  if (scope === null) return false;
  const reference = scope.references.find((candidate) => candidate.identifier === identifier);
  if (reference === undefined) return isDeclared(scope.upper, identifier);
  const definitions = reference.resolved?.defs ?? [];
  return definitions.some(({ node }) => !TYPE_ONLY_DECLARATIONS.includes(node.type));
}

export function globalNameOf(node: ESTree.Node, context: Context): string | undefined {
  const target = bare(node);
  if (target.type === 'Identifier') {
    const scope = context.sourceCode.getScope(target);
    return isDeclared(scope, target) ? undefined : target.name;
  }
  if (target.type !== 'MemberExpression') return undefined;
  return globalNameOf(target.object, context) === GLOBAL_OBJECT_NAME
    ? staticKeyOf(target)
    : undefined;
}

function isPlatformObject(node: ESTree.Node, context: Context): boolean {
  const target = bare(node);
  const owner =
    target.type === 'MemberExpression' && staticKeyOf(target) === 'prototype'
      ? target.object
      : target;
  return PLATFORM_OBJECT_NAMES.includes(globalNameOf(owner, context) ?? '');
}

function isReflectGet(callee: ESTree.Node, context: Context): boolean {
  const member = bare(callee);
  return (
    member.type === 'MemberExpression' &&
    staticKeyOf(member) === 'get' &&
    globalNameOf(member.object, context) === 'Reflect'
  );
}

export const noReflectGet: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow Reflect.get on a value whose type can be stated' },
    schema: [],
    messages: {
      reflectGet:
        '`Reflect.get` hides a missing member from the type checker. Fix: for a value of our own type, state the optional member in the type and call it; for an unknown value, use `propertyOf` from @better-effect/kernel/guards',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node): void {
        const [value, key, ...rest] = node.arguments;
        if (value === undefined || key === undefined || rest.length > 0) return;
        if (value.type === 'SpreadElement' || key.type === 'SpreadElement') return;
        if (!isReflectGet(node.callee, context) || isPlatformObject(value, context)) return;
        context.report({ node, messageId: 'reflectGet' });
      },
    };
  },
};
