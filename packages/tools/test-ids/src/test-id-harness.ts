import ts from 'typescript';
import { RULE_ID_PATTERN, UNKNOWN, unwrap, resolveLocal } from './test-id-syntax.ts';
import type { PropertyValue, Names } from './test-id-syntax.ts';

export const ACTIVE_HOSTS: readonly string[] = Object.freeze(['eslint', 'oxlint']);

export const UNTYPED_ONLY_HOST = 'oxlint';

export const CASE_KEYS: readonly string[] = Object.freeze(['valid', 'invalid']);

export function isNonEmptyArray(
  node: ts.Expression,
  names: Names,
  seen: ReadonlySet<string>,
): boolean {
  const inner = unwrap(node);
  if (ts.isIdentifier(inner)) {
    const value = names.constants.get(inner.text);
    if (value === undefined || seen.has(inner.text)) return false;
    return isNonEmptyArray(value, names, new Set([...seen, inner.text]));
  }
  if (!ts.isArrayLiteralExpression(inner)) return false;
  return inner.elements.some(
    (element) => !ts.isSpreadElement(element) || isNonEmptyArray(element.expression, names, seen),
  );
}

export function memberValue(
  member: ts.ObjectLiteralElementLike,
  key: string,
  names: Names,
  seen: ReadonlySet<ts.Node>,
): PropertyValue {
  if (ts.isSpreadAssignment(member)) return propertyOf(member.expression, key, names, seen);
  const { name } = member;
  const text = ts.isComputedPropertyName(name) ? undefined : name.text;
  if (text !== undefined && text !== key) return undefined;
  if (ts.isShorthandPropertyAssignment(member)) return member.name;
  return text === key && ts.isPropertyAssignment(member) ? member.initializer : UNKNOWN;
}

export function propertyOf(
  node: ts.Expression | undefined,
  key: string,
  names: Names,
  seen: ReadonlySet<ts.Node> = new Set(),
): PropertyValue {
  if (node === undefined) return undefined;
  const object = resolveLocal(node, names);
  if (!ts.isObjectLiteralExpression(object) || seen.has(object)) return UNKNOWN;
  const inside = new Set([...seen, object]);
  for (const member of [...object.properties].toReversed()) {
    const value = memberValue(member, key, names, inside);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function isUntyped(typed: PropertyValue, names: Names): boolean {
  if (typed === undefined) return true;
  return typed !== UNKNOWN && resolveLocal(typed, names).kind === ts.SyntaxKind.FalseKeyword;
}

export function hasActiveHost(options: ts.Expression | undefined, names: Names): boolean {
  const hosts = propertyOf(options, 'hosts', names);
  if (hosts === undefined || hosts === UNKNOWN) return false;
  const list = resolveLocal(hosts, names);
  if (!ts.isArrayLiteralExpression(list)) return false;
  const untyped = isUntyped(propertyOf(options, 'typed', names), names);
  return list.elements.some(
    (host) =>
      ts.isStringLiteral(host) &&
      ACTIVE_HOSTS.includes(host.text) &&
      (untyped || host.text !== UNTYPED_ONLY_HOST),
  );
}

export function harnessId(call: ts.CallExpression): string | undefined {
  const label = call.arguments[0];
  if (label === undefined || !ts.isStringLiteral(label)) return undefined;
  return RULE_ID_PATTERN.test(label.text) ? label.text : undefined;
}

export function harnessProves(call: ts.CallExpression, names: Names): boolean {
  const [, , cases, options] = call.arguments;
  if (harnessId(call) === undefined || !hasActiveHost(options, names)) return false;
  return CASE_KEYS.some((key) => {
    const entries = propertyOf(cases, key, names);
    if (entries === undefined || entries === UNKNOWN) return false;
    return isNonEmptyArray(entries, names, new Set());
  });
}
