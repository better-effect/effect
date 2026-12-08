import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { isExportDeclaration, sourceFileOf } from './airlocks/source-file.ts';

const PACKAGE_DIR = resolve(import.meta.dirname, '../..');
const TSCONFIG_PATH = resolve(PACKAGE_DIR, 'tsconfig.lib.json');

export interface ModuleTarget {
  readonly specifier: string;
  readonly resolved: string | undefined;
}

export function lineCount(text: string): number {
  const parts = text.split('\n');
  return parts.at(-1) === '' ? parts.length - 1 : parts.length;
}

function compilerOptions(): ts.CompilerOptions {
  const config = ts.readConfigFile(TSCONFIG_PATH, (file) => ts.sys.readFile(file));
  return ts.parseJsonConfigFileContent(config.config, ts.sys, PACKAGE_DIR).options;
}

function unwrapped(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) ||
    ts.isAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
    ? unwrapped(expression.expression)
    : expression;
}

function namedModule(node: ts.Node): ts.Expression | undefined {
  if (isExportDeclaration(node)) return node.moduleSpecifier;
  if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
    return undefined;
  }
  const [argument] = node.arguments;
  return argument === undefined ? undefined : unwrapped(argument);
}

function treeSpecifiers(file: string, text: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const named = namedModule(node);
    if (named !== undefined && ts.isStringLiteralLike(named)) found.push(named.text);
    ts.forEachChild(node, visit);
  };
  visit(sourceFileOf(file, text));
  return found;
}

export function moduleTargets(file: string, text: string): readonly ModuleTarget[] {
  const options = compilerOptions();
  const scanned = ts.preProcessFile(text, true, true).importedFiles.map((found) => found.fileName);
  const specifiers = new Set(
    [...scanned, ...treeSpecifiers(file, text)].filter((specifier) => specifier.startsWith('.')),
  );
  return [...specifiers].map((specifier) => {
    const found = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
    const resolved =
      found === undefined ? undefined : resolve(dirname(file), found.resolvedFileName);
    return { specifier, resolved };
  });
}

export function relativeTargets(file: string, text: string): readonly string[] {
  const targets = moduleTargets(file, text).map(
    (target) => target.resolved ?? resolve(dirname(file), target.specifier),
  );
  return [...new Set(targets)];
}
