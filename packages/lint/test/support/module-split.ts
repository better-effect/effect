/** What the specs of a module split measure: the length of a module and the files it names relatively. */
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

const PACKAGE_DIR = resolve(import.meta.dirname, '../..');
const TSCONFIG_PATH = resolve(PACKAGE_DIR, 'tsconfig.lib.json');

/** The lines of a text; a last line without a newline counts too. */
export function lineCount(text: string): number {
  const parts = text.split('\n');
  return parts.at(-1) === '' ? parts.length - 1 : parts.length;
}

/** The module resolution options that the package builds its sources with. */
function compilerOptions(): ts.CompilerOptions {
  const config = ts.readConfigFile(TSCONFIG_PATH, (file) => ts.sys.readFile(file));
  return ts.parseJsonConfigFileContent(config.config, ts.sys, PACKAGE_DIR).options;
}

/** The expression inside parentheses and the type syntax that is erased, which change nothing about what is loaded. */
function unwrapped(expression: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(expression) ||
    ts.isAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
    ? unwrapped(expression.expression)
    : expression;
}

/** The expression that names the module of an `export ... from` declaration or of a dynamic import. */
function namedModule(node: ts.Node): ts.Expression | undefined {
  if (ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword) {
    return undefined;
  }
  const [argument] = node.arguments;
  return argument === undefined ? undefined : unwrapped(argument);
}

/** The specifiers that the pre-processing of TypeScript misses (a namespace re-export) or cannot read (a wrapped literal). */
function treeSpecifiers(file: string, text: string): readonly string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    const named = namedModule(node);
    if (named !== undefined && ts.isStringLiteralLike(named)) found.push(named.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}

/** The files that the relative specifiers of a module resolve to for TypeScript, each once. */
export function relativeTargets(file: string, text: string): readonly string[] {
  const options = compilerOptions();
  const scanned = ts.preProcessFile(text, true, true).importedFiles.map((found) => found.fileName);
  const targets = [...scanned, ...treeSpecifiers(file, text)]
    .filter((specifier) => specifier.startsWith('.'))
    .map((specifier) => {
      const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule;
      return resolve(dirname(file), resolved?.resolvedFileName ?? specifier);
    });
  return [...new Set(targets)];
}
