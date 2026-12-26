import { isAbsolute, join, relative, sep } from 'node:path';
import {
  SymbolFlags,
  SyntaxKind,
  createCompilerHost,
  createProgram,
  createSourceFile,
  forEachChild,
  isCallExpression,
  isExternalModule,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isNamedImports,
  isNewExpression,
  isSourceFile,
  isStringLiteral,
  parseConfigFileTextToJson,
  parseJsonConfigFileContent,
  resolveModuleName,
  sys,
} from 'typescript';
import type {
  CallExpression,
  CompilerHost,
  CompilerOptions,
  Declaration,
  ImportDeclaration,
  NewExpression,
  Node,
  ParsedCommandLine,
  Program,
  SourceFile,
  Symbol,
  TypeChecker,
} from 'typescript';
import { isInScope } from './fix-agent-scope.ts';
import type { FileEdit, FixContext, FixGenerator } from './fix.ts';
import { fieldsOf, joinFields } from './named-error-fields.ts';

export const MISSING_NAMED_ERROR_ID = 'missing-named-error';

export const NAMED_ERROR_SOURCE = '@better-effect/core';

const NAMED_ERROR = 'NamedError';

interface FailContext {
  readonly source: string;
  readonly name: string;
}

const FAIL_CONTEXTS: readonly FailContext[] = Object.freeze([
  Object.freeze({ source: NAMED_ERROR_SOURCE, name: 'OpContext' }),
  Object.freeze({ source: '@better-effect/wire', name: 'FactoryContext' }),
]);

const FAIL_MEMBER = 'fail';

const TSCONFIG = 'tsconfig.json';

const NODE_MODULES = 'node_modules';

const EDITABLE_FILE = Object.freeze(/\.(?:ts|tsx|mts)$/);

const DECLARATION_FILE = Object.freeze(/\.d\.(?:ts|mts|cts)$/);

const ANY_MEANING: SymbolFlags =
  SymbolFlags.Value | SymbolFlags.Type | SymbolFlags.Namespace | SymbolFlags.Alias;

interface Loaded {
  readonly program: Program;
  readonly checker: TypeChecker;
  readonly host: CompilerHost;
  readonly options: CompilerOptions;
}

interface Site {
  readonly name: string;
  readonly call: CallExpression;
  readonly creation: NewExpression;
}

interface Insertion {
  readonly position: number;
  readonly text: string;
}

function keyOf(cwd: string, file: string): string {
  return relative(cwd, file).split(sep).join('/');
}

function isProjectFile(cwd: string, file: string): boolean {
  const key = relative(cwd, file);
  return !key.startsWith('..') && !isAbsolute(key) && !key.split(sep).includes(NODE_MODULES);
}

async function configOf(context: FixContext): Promise<ParsedCommandLine | undefined> {
  const text = await context.read(TSCONFIG);
  if (text === undefined) return undefined;
  const json = parseConfigFileTextToJson(join(context.cwd, TSCONFIG), text);
  if (json.config === undefined) return undefined;
  return parseJsonConfigFileContent(json.config, sys, context.cwd);
}

function stagedHost(options: CompilerOptions, texts: ReadonlyMap<string, string>): CompilerHost {
  const host = createCompilerHost(options, true);
  return {
    ...host,
    fileExists: (file) => texts.has(file) || host.fileExists(file),
    readFile: (file) => texts.get(file) ?? host.readFile(file),
    getSourceFile: (file, languageVersionOrOptions, onError) => {
      const text = texts.get(file);
      return text === undefined
        ? host.getSourceFile(file, languageVersionOrOptions, onError)
        : createSourceFile(file, text, languageVersionOrOptions, true);
    },
  };
}

async function readAll(
  context: FixContext,
  files: readonly string[],
  texts: Map<string, string>,
  asked: Set<string>,
): Promise<void> {
  const pending = files.filter((file) => !asked.has(file));
  for (const file of pending) asked.add(file);
  const read = await Promise.all(
    pending.map(async (file) => ({ file, text: await context.read(keyOf(context.cwd, file)) })),
  );
  for (const { file, text } of read) {
    if (text !== undefined) texts.set(file, text);
  }
}

function rootNamesOf(context: FixContext, parsed: ParsedCommandLine): readonly string[] {
  if (context.scope.length === 0) return parsed.fileNames;
  const configured = parsed.fileNames.filter(
    (file) => DECLARATION_FILE.test(file) || isInScope(keyOf(context.cwd, file), context.scope),
  );
  const named = context.scope
    .filter((entry) => EDITABLE_FILE.test(entry))
    .map((entry) => join(context.cwd, entry).split(sep).join('/'))
    .filter((file) => sys.fileExists(file));
  return [...new Set([...configured, ...named])];
}

async function loadProject(context: FixContext, parsed: ParsedCommandLine): Promise<Loaded> {
  const rootNames = rootNamesOf(context, parsed);
  const texts = new Map<string, string>();
  const asked = new Set<string>();
  let files = rootNames.filter((file) => isProjectFile(context.cwd, file));
  await readAll(context, files, texts, asked);
  for (;;) {
    const host = stagedHost(parsed.options, texts);
    const program = createProgram({ rootNames, options: parsed.options, host });
    files = program
      .getSourceFiles()
      .map((file) => file.fileName)
      .filter((file) => isProjectFile(context.cwd, file) && !asked.has(file));
    await readAll(context, files, texts, asked);
    if (files.every((file) => program.getSourceFile(file)?.text === texts.get(file))) {
      return { program, checker: program.getTypeChecker(), host, options: parsed.options };
    }
  }
}

function contextOf(checker: TypeChecker, from: SourceFile, name: string): Symbol | undefined {
  const moduleSymbol = checker.getSymbolAtLocation(from);
  if (moduleSymbol === undefined) return undefined;
  const exported = checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === name);
  if (exported === undefined || (exported.flags & SymbolFlags.Alias) === 0) return exported;
  return checker.getAliasedSymbol(exported);
}

function failDeclarationsIn(loaded: Loaded, moduleFile: string, name: string): ReadonlySet<Node> {
  const from = loaded.program.getSourceFile(moduleFile);
  const context = from === undefined ? undefined : contextOf(loaded.checker, from, name);
  if (context === undefined) return new Set<Node>();
  const member = loaded.checker.getDeclaredTypeOfSymbol(context).getProperty(FAIL_MEMBER);
  if (member === undefined) return new Set<Node>();
  const signatures = loaded.checker.getTypeOfSymbol(member).getCallSignatures();
  return new Set<Node>(signatures.flatMap(({ declaration }) => declaration ?? []));
}

function moduleFileOf(loaded: Loaded, file: SourceFile, source: string): string | undefined {
  return resolveModuleName(
    source,
    file.fileName,
    loaded.options,
    loaded.host,
    undefined,
    undefined,
    file.impliedNodeFormat,
  ).resolvedModule?.resolvedFileName;
}

function failDeclarationsOf(
  loaded: Loaded,
  file: SourceFile,
  known: Map<string, ReadonlySet<Node>>,
): ReadonlySet<Node> {
  if (moduleFileOf(loaded, file, NAMED_ERROR_SOURCE) === undefined) return new Set<Node>();
  const found = new Set<Node>();
  for (const { source, name } of FAIL_CONTEXTS) {
    const moduleFile = moduleFileOf(loaded, file, source);
    if (moduleFile === undefined) continue;
    const declarations = known.get(moduleFile) ?? failDeclarationsIn(loaded, moduleFile, name);
    known.set(moduleFile, declarations);
    for (const declaration of declarations) found.add(declaration);
  }
  return found;
}

function siteOf(
  checker: TypeChecker,
  failDeclarations: ReadonlySet<Node>,
  node: Node,
): Site | undefined {
  if (!isCallExpression(node)) return undefined;
  const [first] = node.arguments;
  if (first === undefined || !isNewExpression(first) || !isIdentifier(first.expression)) {
    return undefined;
  }
  const name = first.expression.text;
  if (name === NAMED_ERROR) return undefined;
  const declaration: Declaration | Node | undefined =
    checker.getResolvedSignature(node)?.declaration;
  if (declaration === undefined || !failDeclarations.has(declaration)) return undefined;
  if (checker.resolveName(name, first.expression, ANY_MEANING, false) !== undefined) {
    return undefined;
  }
  return { name, call: node, creation: first };
}

function sitesOf(
  checker: TypeChecker,
  failDeclarations: ReadonlySet<Node>,
  file: SourceFile,
): readonly Site[] {
  const found = new Map<string, Site>();
  const visit = (node: Node): void => {
    const site = siteOf(checker, failDeclarations, node);
    if (site !== undefined && !found.has(site.name)) found.set(site.name, site);
    forEachChild(node, visit);
  };
  visit(file);
  return [...found.values()];
}

function statementStart(file: SourceFile, node: Node): number {
  let current = node;
  while (!isSourceFile(current.parent)) current = current.parent;
  return current.getStart(file, true);
}

function isCoreImport(statement: Node): statement is ImportDeclaration {
  return (
    isImportDeclaration(statement) &&
    isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === NAMED_ERROR_SOURCE
  );
}

function isValueNamedErrorImport(declaration: Node | undefined): boolean {
  if (declaration === undefined || !isImportSpecifier(declaration)) return false;
  const clause = declaration.parent.parent;
  return (
    (declaration.propertyName ?? declaration.name).text === NAMED_ERROR &&
    !declaration.isTypeOnly &&
    clause.phaseModifier !== SyntaxKind.TypeKeyword &&
    isCoreImport(clause.parent)
  );
}

function importInsertion(file: SourceFile, eol: string): Insertion {
  const target = file.statements
    .filter(isCoreImport)
    .find(
      (statement) =>
        statement.importClause?.phaseModifier !== SyntaxKind.TypeKeyword &&
        statement.importClause?.namedBindings !== undefined &&
        isNamedImports(statement.importClause.namedBindings) &&
        statement.importClause.namedBindings.elements.length > 0,
    );
  const bindings = target?.importClause?.namedBindings;
  const first =
    bindings !== undefined && isNamedImports(bindings) ? bindings.elements[0] : undefined;
  if (first !== undefined) return { position: first.getStart(file), text: `${NAMED_ERROR}, ` };
  const line = `import { ${NAMED_ERROR} } from '${NAMED_ERROR_SOURCE}';`;
  const last = file.statements.filter(isImportDeclaration).at(-1);
  if (last !== undefined) return { position: last.getEnd(), text: `${eol}${line}` };
  const [firstStatement] = file.statements;
  return { position: firstStatement?.getStart(file, true) ?? 0, text: `${line}${eol}` };
}

function classText(name: string, fields: readonly string[]): string {
  const base = `class ${name} extends ${NAMED_ERROR}('${name}')`;
  return fields.length === 0 ? `${base} {}` : `${base}<{ ${joinFields(fields)} }> {}`;
}

function classInsertions(
  loaded: Loaded,
  file: SourceFile,
  sites: readonly Site[],
  eol: string,
): readonly Insertion[] {
  const scope = { checker: loaded.checker, sourceFile: file };
  return sites.flatMap((site) => {
    const fields = fieldsOf(scope, site.creation);
    if (fields === undefined) return [];
    return [
      {
        position: statementStart(file, site.call),
        text: `${classText(site.name, fields)}${eol}${eol}`,
      },
    ];
  });
}

function applyInsertions(text: string, insertions: readonly Insertion[]): string {
  const ordered = insertions.toSorted((left, right) => left.position - right.position);
  let result = '';
  let cursor = 0;
  for (const insertion of ordered) {
    result += text.slice(cursor, insertion.position) + insertion.text;
    cursor = insertion.position;
  }
  return result + text.slice(cursor);
}

function editedText(loaded: Loaded, file: SourceFile, sites: readonly Site[]): string | undefined {
  const symbol = loaded.checker.resolveName(NAMED_ERROR, file, ANY_MEANING, false);
  const bound = symbol !== undefined;
  if (bound && !isValueNamedErrorImport(symbol.declarations?.[0])) return undefined;
  const eol = file.text.includes('\r\n') ? '\r\n' : '\n';
  const classes = classInsertions(loaded, file, sites, eol);
  if (classes.length === 0) return undefined;
  const imports = bound ? [] : [importInsertion(file, eol)];
  return applyInsertions(file.text, [...imports, ...classes]);
}

function isEditable(context: FixContext, file: SourceFile): boolean {
  return (
    EDITABLE_FILE.test(file.fileName) &&
    !DECLARATION_FILE.test(file.fileName) &&
    isProjectFile(context.cwd, file.fileName) &&
    isExternalModule(file) &&
    isInScope(keyOf(context.cwd, file.fileName), context.scope)
  );
}

function editsOf(context: FixContext, loaded: Loaded): readonly FileEdit[] {
  const known = new Map<string, ReadonlySet<Node>>();
  const files = loaded.program
    .getSourceFiles()
    .filter((file) => isEditable(context, file))
    .toSorted((left, right) => (left.fileName < right.fileName ? -1 : 1));
  return files.flatMap((file) => {
    const failDeclarations = failDeclarationsOf(loaded, file, known);
    const sites = sitesOf(loaded.checker, failDeclarations, file);
    const text = sites.length === 0 ? undefined : editedText(loaded, file, sites);
    return text === undefined ? [] : [{ file: keyOf(context.cwd, file.fileName), text }];
  });
}

async function generate(context: FixContext): Promise<readonly FileEdit[]> {
  const parsed = await configOf(context);
  if (parsed === undefined) return [];
  return editsOf(context, await loadProject(context, parsed));
}

export const missingNamedErrorGenerator: FixGenerator = Object.freeze<FixGenerator>({
  id: MISSING_NAMED_ERROR_ID,
  generate,
});
