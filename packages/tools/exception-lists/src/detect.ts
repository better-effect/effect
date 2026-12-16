import path from 'node:path';
import ts from 'typescript';
import {
  ALLOW_FILE_SUFFIX,
  CONSTANT_NAME,
  INLINE_LIST,
  INLINE_SETTING,
  ROOT_OFF_FILES,
  ROOT_OFF_REPO,
  WHOLE_LANGUAGE,
} from './model.ts';
import type { DetectedList, ListKind } from './model.ts';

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
  if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name)) return node.name.text;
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

function listAt(file: string, node: ts.Node, settingFactory: string): DetectedList | undefined {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    CONSTANT_NAME.test(node.name.text)
  ) {
    return listOf(file, node.name.text, 'constant', node);
  }
  if (isTestFile(file) || file === settingFactory) return undefined;
  if (ts.isCallExpression(node)) return callAt(file, node);
  if (ts.isObjectLiteralExpression(node) && isRootOff(node)) {
    return listOf(file, INLINE_SETTING, 'rule-off', node);
  }
  return undefined;
}

export function listsInSource(
  file: string,
  text: string,
  settingFactory: string,
): readonly DetectedList[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: DetectedList[] = [];
  const visit = (node: ts.Node): void => {
    const hit = listAt(file, node, settingFactory);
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
