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

const KIT_PREFIX = '@better-effect/kit/';

const KIT_CORE_SOURCE = `${KIT_PREFIX}core`;

const CORE_SOURCES: readonly string[] = Object.freeze([NAMED_ERROR_SOURCE, KIT_CORE_SOURCE]);

const NAMED_ERROR = 'NamedError';

const OP_CONTEXT = 'OpContext';

const FAIL_MEMBER = 'fail';

const TSCONFIG = 'tsconfig.json';

const NODE_MODULES = 'node_modules';

const EDITABLE_FILE = Object.freeze(/\.(?:ts|tsx|mts)$/);

const DECLARATION_FILE = Object.freeze(/\.d\.(?:ts|mts)$/);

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

async function loadProject(context: FixContext, parsed: ParsedCommandLine): Promise<Loaded> {
  const texts = new Map<string, string>();
  const asked = new Set<string>();
  let files = parsed.fileNames.filter((file) => isProjectFile(context.cwd, file));
  for (;;) {
    await readAll(context, files, texts, asked);
    const host = stagedHost(parsed.options, texts);
    const program = createProgram({
      rootNames: parsed.fileNames,
      options: parsed.options,
      host,
    });
    files = program
      .getSourceFiles()
      .map((file) => file.fileName)
      .filter((file) => isProjectFile(context.cwd, file) && !asked.has(file));
    if (files.length === 0) {
      return { program, checker: program.getTypeChecker(), host, options: parsed.options };
    }
  }
}

function opContextOf(checker: TypeChecker, core: SourceFile): Symbol | undefined {
  const moduleSymbol = checker.getSymbolAtLocation(core);
  if (moduleSymbol === undefined) return undefined;
  const exported = checker
    .getExportsOfModule(moduleSymbol)
    .find((symbol) => symbol.name === OP_CONTEXT);
  if (exported === undefined || (exported.flags & SymbolFlags.Alias) === 0) return exported;
  return checker.getAliasedSymbol(exported);
}

function failMembersOf(loaded: Loaded, coreFile: string): ReadonlySet<Node> {
  const core = loaded.program.getSourceFile(coreFile);
  const context = core === undefined ? undefined : opContextOf(loaded.checker, core);
  if (context === undefined) return new Set<Node>();
  const member = loaded.checker.getDeclaredTypeOfSymbol(context).getProperty(FAIL_MEMBER);
  return new Set<Node>(member?.declarations ?? []);
}

interface CoreModules {
  readonly sources: readonly string[];
  readonly failDeclarations: ReadonlySet<Node>;
}

function failDeclarationsOf(
  loaded: Loaded,
  file: SourceFile,
  source: string,
  known: Map<string, ReadonlySet<Node>>,
): ReadonlySet<Node> | undefined {
  const resolved = resolveModuleName(
    source,
    file.fileName,
    loaded.options,
    loaded.host,
    undefined,
    undefined,
    file.impliedNodeFormat,
  ).resolvedModule;
  if (resolved === undefined) return undefined;
  const cached = known.get(resolved.resolvedFileName);
  if (cached !== undefined) return cached;
  const declarations = failMembersOf(loaded, resolved.resolvedFileName);
  known.set(resolved.resolvedFileName, declarations);
  return declarations;
}

function coreModulesOf(
  loaded: Loaded,
  file: SourceFile,
  known: Map<string, ReadonlySet<Node>>,
): CoreModules {
  const found = CORE_SOURCES.flatMap((source) => {
    const declarations = failDeclarationsOf(loaded, file, source, known);
    return declarations === undefined ? [] : [{ source, declarations }];
  });
  return {
    sources: found.map((module) => module.source),
    failDeclarations: new Set(found.flatMap((module) => [...module.declarations])),
  };
}

function declaresFail(failDeclarations: ReadonlySet<Node>, declaration: Node): boolean {
  return failDeclarations.has(declaration) || failDeclarations.has(declaration.parent);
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
  if (declaration === undefined || !declaresFail(failDeclarations, declaration)) return undefined;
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

function specifierOf(statement: Node): string | undefined {
  return isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)
    ? statement.moduleSpecifier.text
    : undefined;
}

function isCoreImport(statement: Node): statement is ImportDeclaration {
  const specifier = specifierOf(statement);
  return specifier !== undefined && CORE_SOURCES.includes(specifier);
}

function newImportSource(file: SourceFile, resolved: readonly string[]): string {
  const specifiers = file.statements.flatMap((statement) => specifierOf(statement) ?? []);
  const core = specifiers.find((specifier) => CORE_SOURCES.includes(specifier));
  if (core !== undefined) return core;
  if (specifiers.some((specifier) => specifier.startsWith(KIT_PREFIX))) return KIT_CORE_SOURCE;
  return resolved[0] ?? NAMED_ERROR_SOURCE;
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

function importInsertion(file: SourceFile, resolved: readonly string[], eol: string): Insertion {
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
  const line = `import { ${NAMED_ERROR} } from '${newImportSource(file, resolved)}';`;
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

function editedText(
  loaded: Loaded,
  file: SourceFile,
  sites: readonly Site[],
  resolved: readonly string[],
): string | undefined {
  const symbol = loaded.checker.resolveName(NAMED_ERROR, file, ANY_MEANING, false);
  const bound = symbol !== undefined;
  if (bound && !isValueNamedErrorImport(symbol.declarations?.[0])) return undefined;
  const eol = file.text.includes('\r\n') ? '\r\n' : '\n';
  const classes = classInsertions(loaded, file, sites, eol);
  if (classes.length === 0) return undefined;
  const imports = bound ? [] : [importInsertion(file, resolved, eol)];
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
    const core = coreModulesOf(loaded, file, known);
    const sites = sitesOf(loaded.checker, core.failDeclarations, file);
    const text = sites.length === 0 ? undefined : editedText(loaded, file, sites, core.sources);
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
