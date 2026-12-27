import { posix } from 'node:path';
import type {
  CallExpression,
  CompilerHost,
  Expression,
  Identifier,
  ImportDeclaration,
  NamedImports,
  Node,
  SourceFile,
  Symbol as SymbolOfName,
  TypeChecker,
} from 'typescript';
import {
  ScriptTarget,
  createProgram,
  createSourceFile,
  forEachChild,
  isCallExpression,
  isExportSpecifier,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isNamedImports,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
} from 'typescript';
import { NO_RETRY_NAME } from './no-retry-helper.ts';
import { applyEdits, importEdit, relativeSpecifier } from './repair-spec-text.ts';
import type { TextEdit } from './repair-spec-text.ts';
import type { ImportExtension } from './types.ts';

export interface LiftInput {
  readonly file: string;
  readonly text: string;
  readonly mark: string;
  readonly target: string;
  readonly style: ImportExtension;
}

interface MarkedCall {
  readonly call: CallExpression;
  readonly callee: string;
  readonly classify: Expression;
}

const RELATIVE_MODULE: RegExp = Object.freeze(/^\.\.?\//u);
const TYPESCRIPT_MODULE: RegExp = Object.freeze(/\.(?:[cm]?ts|tsx)$/u);
const JAVASCRIPT_MODULE: RegExp = Object.freeze(/\.(?:[cm]?js|jsx)$/u);
const ASSET_OR_UNKNOWN_SUFFIX: RegExp = Object.freeze(/\.[^./]+$/u);
const FIRST_SUFFIX = 2;

function nodesIn(file: SourceFile): readonly Node[] {
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    nodes.push(node);
    forEachChild(node, visit);
  };
  visit(file);
  return nodes;
}

function markedCallOf(node: Node, mark: string): MarkedCall | undefined {
  if (!isCallExpression(node) || !isIdentifier(node.expression)) return undefined;
  const [options] = node.arguments;
  if (options === undefined || !isObjectLiteralExpression(options)) return undefined;
  const properties = options.properties.filter(isPropertyAssignment);
  const isMarked = properties.some(({ name }) => isStringLiteral(name) && name.text === mark);
  const classify = properties.find(({ name }) => isIdentifier(name) && name.text === 'classify');
  return isMarked && classify !== undefined
    ? { call: node, callee: node.expression.text, classify: classify.initializer }
    : undefined;
}

function callEdits(marked: MarkedCall, name: string, file: SourceFile): readonly TextEdit[] {
  const { call, classify } = marked;
  return [
    { start: call.getStart(file), end: classify.getStart(file), text: `${name}(` },
    { start: classify.getEnd(), end: call.getEnd(), text: ')' },
  ];
}

function freeName(taken: ReadonlySet<string>): string {
  if (!taken.has(NO_RETRY_NAME)) return NO_RETRY_NAME;
  let suffix = FIRST_SUFFIX;
  while (taken.has(`${NO_RETRY_NAME}${String(suffix)}`)) suffix += 1;
  return `${NO_RETRY_NAME}${String(suffix)}`;
}

function styleOfModule(module: string): ImportExtension | undefined {
  if (!RELATIVE_MODULE.test(module)) return undefined;
  if (TYPESCRIPT_MODULE.test(module)) return '.ts';
  if (JAVASCRIPT_MODULE.test(module)) return '.js';
  return ASSET_OR_UNKNOWN_SUFFIX.test(module) ? undefined : '';
}

function styleOf(
  imports: readonly ImportDeclaration[],
  fallback: ImportExtension,
): ImportExtension {
  for (const { moduleSpecifier } of imports) {
    const style = styleOfModule(isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : '');
    if (style !== undefined) return style === '.ts' ? fallback : style;
  }
  return fallback;
}

function checkerOf(source: SourceFile): TypeChecker {
  const { fileName } = source;
  const host: CompilerHost = {
    getSourceFile: (name) => (name === fileName ? source : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === fileName,
    readFile: () => undefined,
  };
  const options = { allowJs: true, noLib: true, noResolve: true };
  return createProgram([fileName], options, host).getTypeChecker();
}

function referencedBy(node: Identifier, checker: TypeChecker): SymbolOfName | undefined {
  const { parent } = node;
  if (isShorthandPropertyAssignment(parent) && parent.name === node) {
    return checker.getShorthandAssignmentValueSymbol(parent);
  }
  return isExportSpecifier(parent)
    ? checker.getExportSpecifierLocalTargetSymbol(parent)
    : checker.getSymbolAtLocation(node);
}

function unusedCallees(
  file: SourceFile,
  nodes: readonly Node[],
  calls: readonly MarkedCall[],
): ReadonlySet<string> {
  const checker = checkerOf(file);
  const lifted = new Set<Node>(calls.map(({ call }) => call.expression));
  const used = new Set(
    nodes
      .filter(isIdentifier)
      .filter((node) => !lifted.has(node) && !isImportSpecifier(node.parent))
      .map((node) => referencedBy(node, checker)),
  );
  const unused = calls.filter(
    ({ call }) => !used.has(checker.getSymbolAtLocation(call.expression)),
  );
  return new Set(unused.map(({ callee }) => callee));
}

function wholeImport(declaration: ImportDeclaration, file: SourceFile): TextEdit {
  const end = declaration.getEnd();
  const gap = /^[ \t]*(?:\r?\n)?/u.exec(file.text.slice(end))?.[0] ?? '';
  return { start: declaration.getStart(file), end: end + gap.length, text: '' };
}

function withoutNames(
  declaration: ImportDeclaration,
  bindings: NamedImports,
  unused: ReadonlySet<string>,
  file: SourceFile,
): TextEdit | undefined {
  const kept = bindings.elements.filter((element) => !unused.has(element.name.text));
  if (kept.length === bindings.elements.length) return undefined;
  if (kept.length > 0) {
    const names = kept.map((element) => element.getText(file)).join(', ');
    return { start: bindings.getStart(file), end: bindings.getEnd(), text: `{ ${names} }` };
  }
  const defaultName = declaration.importClause?.name;
  return defaultName === undefined
    ? wholeImport(declaration, file)
    : { start: defaultName.getEnd(), end: bindings.getEnd(), text: '' };
}

function removalOf(
  declaration: ImportDeclaration,
  unused: ReadonlySet<string>,
  file: SourceFile,
): TextEdit | undefined {
  const bindings = declaration.importClause?.namedBindings;
  return bindings !== undefined && isNamedImports(bindings)
    ? withoutNames(declaration, bindings, unused, file)
    : undefined;
}

function importEdits(
  file: SourceFile,
  imports: readonly ImportDeclaration[],
  unused: ReadonlySet<string>,
  line: string,
): readonly TextEdit[] {
  const removals = imports.flatMap((declaration) => removalOf(declaration, unused, file) ?? []);
  const last = imports.at(-1);
  const start = last?.getStart(file);
  const replaced = removals.find((edit) => edit.start === start);
  if (last === undefined || replaced === undefined) return [...removals, importEdit(file, line)];
  return [
    ...removals.filter((edit) => edit !== replaced),
    { start: replaced.start, end: last.getEnd(), text: line },
  ];
}

export function unmarkAirlocks(text: string, mark: string): string | undefined {
  if (!text.includes(mark)) return undefined;
  return text.replaceAll(new RegExp(`,\\s*(['"])${mark}\\1\\s*:\\s*true`, 'gu'), '');
}

export function liftAirlocks(input: LiftInput): string | undefined {
  const { text, mark, target } = input;
  if (!text.includes(mark)) return undefined;
  const virtualName = `/caller${posix.extname(input.file)}`;
  const file = createSourceFile(virtualName, text, ScriptTarget.Latest, true);
  const nodes = nodesIn(file);
  const marked = nodes.flatMap((node) => markedCallOf(node, mark) ?? []);
  if (marked.length === 0) return unmarkAirlocks(text, mark);
  const name = freeName(new Set(nodes.filter(isIdentifier).map((node) => node.text)));
  const imports = file.statements.filter(isImportDeclaration);
  const specifier = relativeSpecifier(input.file, target, styleOf(imports, input.style));
  const binding = name === NO_RETRY_NAME ? name : `${NO_RETRY_NAME} as ${name}`;
  const quotedSpecifier = `'${specifier
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')}'`;
  const line = `import { ${binding} } from ${quotedSpecifier};`;
  const lifted = applyEdits(text, [
    ...marked.flatMap((call) => callEdits(call, name, file)),
    ...importEdits(file, imports, unusedCallees(file, nodes, marked), line),
  ]);
  return unmarkAirlocks(lifted, mark) ?? lifted;
}
