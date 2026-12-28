import ts from 'typescript';

interface ImportSite {
  readonly specifier: string;
  readonly start: number;
  readonly end: number;
  readonly delimiter: string;
}

export function encodedSpecifier(specifier: string, delimiter: string): string {
  const escaped = JSON.stringify(specifier).slice(1, -1);
  if (delimiter === '"') return escaped;
  const content = escaped.replaceAll('\\"', '"').replaceAll(delimiter, `\\${delimiter}`);
  return delimiter === '`' ? content.replaceAll('${', '\\${') : content;
}

function unwrapped(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return unwrapped(node.expression);
  }
  return node;
}

function checkerOf(file: ts.SourceFile): ts.TypeChecker {
  const options = { noLib: true, noResolve: true, allowJs: true, types: [] };
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (name === file.fileName ? file : undefined),
    getDefaultLibFileName: () => '',
    writeFile: () => undefined,
    getCurrentDirectory: () => '',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === file.fileName,
    readFile: (name) => (name === file.fileName ? file.text : undefined),
  };
  return ts.createProgram([file.fileName], options, host).getTypeChecker();
}

function referenceOf(node: ts.Node, checker: () => ts.TypeChecker): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
    const literal = node.argument.literal;
    return ts.isStringLiteral(literal) ? literal : undefined;
  }
  return ts.isCallExpression(node) ? callReference(node, checker) : undefined;
}

function callReference(
  node: ts.CallExpression,
  checker: () => ts.TypeChecker,
): ts.Expression | undefined {
  const callee = unwrapped(node.expression);
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0];
  if (!ts.isIdentifier(callee) || callee.text !== 'require' || node.arguments.length !== 1) {
    return undefined;
  }
  const symbol = checker().getSymbolAtLocation(callee);
  return (symbol?.declarations?.length ?? 0) > 0 ? undefined : node.arguments[0];
}

export function importSites(file: string, text: string): readonly ImportSite[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let checker: ts.TypeChecker | undefined;
  const getChecker = (): ts.TypeChecker => {
    checker ??= checkerOf(source);
    return checker;
  };
  const sites: ImportSite[] = [];
  function visit(node: ts.Node): void {
    const expression = referenceOf(node, getChecker);
    const token = expression === undefined ? undefined : unwrapped(expression);
    if (token !== undefined && ts.isStringLiteralLike(token)) {
      const start = token.getStart(source);
      const end = token.getEnd() - 1;
      const delimiter = text[start];
      if (delimiter !== undefined && start < end && text[end] === delimiter) {
        sites.push({ specifier: token.text, start: start + 1, end, delimiter });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return sites;
}
