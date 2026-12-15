import path from 'node:path';
import ts from 'typescript';
import type { KnownList } from './exception-lists-known.ts';

export type ListKind = 'allow-file' | 'constant' | 'rule-off';

export interface DetectedList {
  readonly file: string;
  readonly name: string;
  readonly kind: ListKind;
  readonly rule?: string;
}

export const ALLOW_FILE_SUFFIX = '-allow.json';
export const CONSTANT_NAME = /_(?:DEBT|EXEMPT|PENDING)$/u;
export const ROOT_OFF_FILES = 'rootOff';
export const ROOT_OFF_REPO = 'rootOffForRepo';
export const WHOLE_LANGUAGE = 'TS';
export const INLINE_LIST = '[inline list]';
export const INLINE_SETTING = '[inline setting]';
export const SETTING_FACTORY = 'packages/lint/src/catalogue/internal-settings.ts';

const UNIT_SEPARATOR = '\u001F';

function isTestFile(file: string): boolean {
  return file.split('/').includes('test') || file.endsWith('.spec.ts');
}

function stringValue(node: ts.Expression): string | undefined {
  return ts.isStringLiteralLike(node) ? node.text : undefined;
}

function propertyNamed(node: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const found = node.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === name,
  );
  return found?.initializer;
}

function ruleOf(node: ts.Node): string | undefined {
  if (ts.isSourceFile(node)) return undefined;
  const id = ts.isObjectLiteralExpression(node) ? propertyNamed(node, 'id') : undefined;
  const value = id === undefined ? undefined : stringValue(id);
  return value ?? ruleOf(node.parent);
}

function listOf(file: string, name: string, kind: ListKind, node: ts.Node): DetectedList {
  const rule = kind === 'rule-off' ? ruleOf(node.parent) : undefined;
  return rule === undefined ? { file, name, kind } : { file, name, kind, rule };
}

function listedBy(argument: ts.Expression | undefined): string | undefined {
  if (argument === undefined) return INLINE_LIST;
  if (ts.isIdentifier(argument)) {
    const skipped = argument.text === WHOLE_LANGUAGE || CONSTANT_NAME.test(argument.text);
    return skipped ? undefined : argument.text;
  }
  return ts.isArrayLiteralExpression(argument) ? INLINE_LIST : INLINE_SETTING;
}

function callAt(file: string, node: ts.CallExpression): DetectedList | undefined {
  if (!ts.isIdentifier(node.expression)) return undefined;
  if (node.expression.text === ROOT_OFF_REPO) return listOf(file, ROOT_OFF_REPO, 'rule-off', node);
  if (node.expression.text !== ROOT_OFF_FILES) return undefined;
  const name = listedBy(node.arguments[0]);
  return name === undefined ? undefined : listOf(file, name, 'rule-off', node);
}

function isRootOff(node: ts.ObjectLiteralExpression): boolean {
  const gate = propertyNamed(node, 'gate');
  const level = propertyNamed(node, 'level');
  return (
    gate !== undefined &&
    level !== undefined &&
    stringValue(gate) === 'root' &&
    stringValue(level) === 'off'
  );
}

function listAt(file: string, node: ts.Node): DetectedList | undefined {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    CONSTANT_NAME.test(node.name.text)
  ) {
    return listOf(file, node.name.text, 'constant', node);
  }
  if (isTestFile(file) || file === SETTING_FACTORY) return undefined;
  if (ts.isCallExpression(node)) return callAt(file, node);
  if (ts.isObjectLiteralExpression(node) && isRootOff(node)) {
    return listOf(file, INLINE_SETTING, 'rule-off', node);
  }
  return undefined;
}

export function listsInSource(file: string, text: string): readonly DetectedList[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: DetectedList[] = [];
  const visit = (node: ts.Node): void => {
    const hit = listAt(file, node);
    if (hit !== undefined) found.push(hit);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export function listsInFileName(file: string): readonly DetectedList[] {
  const base = path.posix.basename(file);
  return base.endsWith(ALLOW_FILE_SUFFIX) ? [{ file, name: base, kind: 'allow-file' }] : [];
}

function keyOf(list: {
  readonly file: string;
  readonly name: string;
  readonly rule?: string;
}): string {
  return [list.file, list.name, list.rule ?? ''].join(UNIT_SEPARATOR);
}

function describe(list: { readonly name: string; readonly rule?: string }): string {
  return list.rule === undefined ? list.name : `${list.name} (rule ${list.rule})`;
}

export function unknownLists(
  detected: readonly DetectedList[],
  known: readonly KnownList[],
): readonly DetectedList[] {
  const knownKeys = new Set(known.map(keyOf));
  const seen = new Set<string>();
  return detected.filter((list) => {
    const key = keyOf(list);
    if (knownKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function staleLists(
  detected: readonly DetectedList[],
  known: readonly KnownList[],
): readonly KnownList[] {
  const detectedKeys = new Set(detected.map(keyOf));
  return known.filter((list) => !detectedKeys.has(keyOf(list)));
}

export function formatUnknown(list: DetectedList): string {
  return `${list.file}: ${describe(list)} is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner`;
}

export function formatStale(list: KnownList): string {
  return `${list.file}: ${describe(list)} is on KNOWN_LISTS but the list no longer exists (removed by ${list.removedBy}): remove it from KNOWN_LISTS in tools/scripts/exception-lists-known.ts`;
}
