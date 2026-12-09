import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  forEachChild,
  isClassDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isInterfaceDeclaration,
  isObjectLiteralExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableDeclaration,
} from './airlocks/vocabulary-ts.ts';
import {
  PACKAGE_PREFIX,
  SOURCE_CONDITION,
  SPEC_FOLDER,
  SURFACE_SOURCE,
  fail,
  isRecord,
} from './vocabulary-model.ts';
import type { Json, Occurrence, ScopeKind } from './vocabulary-model.ts';

export interface Declared {
  readonly at: ts.Node;
  readonly kind: ScopeKind;
  readonly name: string;
  readonly owner: string | undefined;
}

export function textOf(name: ts.Node | undefined): string | undefined {
  if (name !== undefined && (isIdentifier(name) || isStringLiteral(name))) return name.text;
  return undefined;
}

function isHidden(node: ts.Declaration): boolean {
  const flags = ts.getCombinedModifierFlags(node);
  return (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0;
}

function declaredNameOf(node: ts.Node): ts.Node | undefined {
  if (ts.isClassLike(node) || isFunctionDeclaration(node)) return node.name;
  if (isInterfaceDeclaration(node) || isTypeAliasDeclaration(node)) return node.name;
  return isVariableDeclaration(node) ? node.name : undefined;
}

function ownerNameOf(node: ts.Node): string | undefined {
  if (ts.isSourceFile(node)) return undefined;
  return textOf(declaredNameOf(node.parent)) ?? ownerNameOf(node.parent);
}

function isMember(node: ts.Node): node is ts.ClassElement | ts.TypeElement {
  return (
    ts.isPropertySignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function namedErrorTag(node: ts.Node): ts.StringLiteral | undefined {
  if (!ts.isCallExpression(node) || !ts.isExpressionWithTypeArguments(node.parent))
    return undefined;
  const callee = node.expression;
  const member = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
  const called = isIdentifier(callee) ? callee.text : member;
  const [tag] = node.arguments;
  return called === 'NamedError' && tag !== undefined && isStringLiteral(tag) ? tag : undefined;
}

function memberOf(node: ts.ClassElement | ts.TypeElement): Declared | undefined {
  const name = textOf(node.name);
  if (name === undefined || isHidden(node)) return undefined;
  const written = isObjectLiteralExpression(node.parent);
  return {
    at: node.name ?? node,
    kind: 'member',
    name,
    owner: written ? undefined : ownerNameOf(node),
  };
}

function keyOf(node: ts.ObjectLiteralElementLike): Declared | undefined {
  const name = textOf(node.name);
  return name === undefined
    ? undefined
    : { at: node.name ?? node, kind: 'member', name, owner: undefined };
}

export function declaredBy(node: ts.Node): Declared | undefined {
  if (isObjectLiteralExpression(node.parent) && ts.isObjectLiteralElementLike(node)) {
    return keyOf(node);
  }
  if (isMember(node)) return memberOf(node);
  if (ts.isParameter(node) && isIdentifier(node.name)) {
    return { at: node.name, kind: 'param', name: node.name.text, owner: ownerNameOf(node) };
  }
  if (
    ts.isLiteralTypeNode(node) &&
    isStringLiteral(node.literal) &&
    !ts.isImportTypeNode(node.parent)
  ) {
    return { at: node.literal, kind: 'literal', name: node.literal.text, owner: ownerNameOf(node) };
  }
  const tag = namedErrorTag(node);
  return tag === undefined
    ? undefined
    : { at: tag, kind: 'literal', name: tag.text, owner: ownerNameOf(node) };
}

function declarationNames(node: ts.Declaration): readonly Declared[] {
  const name = ts.getNameOfDeclaration(node);
  const text = textOf(name);
  if (text === undefined || name === undefined) return [];
  const root: Declared = { at: name, kind: 'export', name: text, owner: undefined };
  return isClassDeclaration(node) ? [root, { ...root, kind: 'class' }] : [root];
}

export function statementNames(statement: ts.Statement): readonly Declared[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(declarationNames);
  }
  const isDeclaration =
    isClassDeclaration(statement) ||
    isInterfaceDeclaration(statement) ||
    isTypeAliasDeclaration(statement) ||
    isFunctionDeclaration(statement) ||
    ts.isEnumDeclaration(statement);
  return isDeclaration ? declarationNames(statement) : [];
}

export function toOccurrence(
  declared: Declared,
  root: string,
  packages: readonly string[],
  lineOffset = 0,
  file?: string,
): Occurrence {
  const source = declared.at.getSourceFile();
  const { line, character } = source.getLineAndCharacterOfPosition(declared.at.getStart(source));
  return {
    file: file ?? path.relative(root, source.fileName).split(path.sep).join('/'),
    line: line + 1 + lineOffset,
    column: character + 1,
    kind: declared.kind,
    name: declared.name,
    ...(declared.owner === undefined ? {} : { owner: declared.owner }),
    packages,
  };
}

interface Reader {
  readonly root: string;
  readonly checker: ts.TypeChecker;
  readonly inScope: (file: string) => boolean;
  readonly visited: Set<ts.Node>;
  readonly found: Map<string, Occurrence>;
  readonly packages: readonly string[];
}

function identityOf(occurrence: Occurrence): string {
  const { file, line, column, kind, owner, name } = occurrence;
  return [file, line, column, kind, owner ?? '', name].join('|');
}

function record(reader: Reader, declared: Declared): void {
  const occurrence = toOccurrence(declared, reader.root, reader.packages);
  reader.found.set(identityOf(occurrence), occurrence);
}

function relativeFile(reader: Reader, node: ts.Node): string {
  return path.relative(reader.root, node.getSourceFile().fileName).split(path.sep).join('/');
}

function referenceTarget(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  if (ts.isTypeQueryNode(node)) return node.exprName;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

function referenceName(node: ts.Node): ts.Node | undefined {
  const target = referenceTarget(node);
  if (target === undefined) return undefined;
  if (ts.isQualifiedName(target)) return target.right;
  return ts.isPropertyAccessExpression(target) ? target.name : target;
}

function isReachable(node: ts.Node): boolean {
  return (
    isClassDeclaration(node) ||
    isInterfaceDeclaration(node) ||
    isTypeAliasDeclaration(node) ||
    isFunctionDeclaration(node) ||
    isVariableDeclaration(node)
  );
}

function targetsOf(reader: Reader, node: ts.Node): readonly ts.Node[] {
  const name = referenceName(node);
  const symbol = name === undefined ? undefined : reader.checker.getSymbolAtLocation(name);
  if (symbol === undefined) return [];
  const resolved =
    (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : reader.checker.getAliasedSymbol(symbol);
  return (resolved.declarations ?? []).filter(
    (declaration) => isReachable(declaration) && reader.inScope(relativeFile(reader, declaration)),
  );
}

function isSkipped(child: ts.Node): boolean {
  const { parent } = child;
  const inFunction = ts.isFunctionLike(parent);
  if (inFunction && (ts.isBlock(child) || ('body' in parent && parent.body === child))) return true;
  const holder = isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent);
  const initialiser = holder && parent.initializer === child;
  return initialiser && !(ts.isArrowFunction(child) || ts.isFunctionExpression(child));
}

function scan(reader: Reader, node: ts.Node): void {
  const declared = declaredBy(node);
  if (declared !== undefined) record(reader, declared);
  for (const target of targetsOf(reader, node)) reach(reader, target);
  forEachChild(node, (child) => {
    if (!isSkipped(child)) scan(reader, child);
  });
}

function reach(reader: Reader, declaration: ts.Node): void {
  if (reader.visited.has(declaration)) return;
  reader.visited.add(declaration);
  scan(reader, declaration);
}

function nameNodeFor(exported: ts.Symbol, declaration: ts.Declaration): ts.Node {
  const own = ts.getNameOfDeclaration(declaration);
  const written = exported.declarations?.[0];
  return own !== undefined && textOf(own) === exported.name ? own : (written ?? declaration);
}

function recordBinding(reader: Reader, exported: ts.Symbol, declaration: ts.Declaration): void {
  const at = nameNodeFor(exported, declaration);
  record(reader, { at, kind: 'export', name: exported.name, owner: undefined });
  if (isClassDeclaration(declaration)) {
    record(reader, { at, kind: 'class', name: exported.name, owner: undefined });
  }
}

function readExports(reader: Reader, file: ts.SourceFile): void {
  const moduleSymbol = reader.checker.getSymbolAtLocation(file);
  if (moduleSymbol === undefined) return;
  for (const exported of reader.checker.getExportsOfModule(moduleSymbol)) {
    const target =
      (exported.flags & ts.SymbolFlags.Alias) === 0
        ? exported
        : reader.checker.getAliasedSymbol(exported);
    const own = (target.declarations ?? []).filter((declaration) =>
      reader.inScope(relativeFile(reader, declaration)),
    );
    for (const declaration of own) {
      if (exported.name !== 'default') recordBinding(reader, exported, declaration);
      reach(reader, declaration);
    }
  }
}

function compilerOptions(root: string): ts.CompilerOptions {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  if (!isRecord(raw)) {
    return fail(
      `tsconfig.base.json not found or not valid in ${root}: the vocabulary check reads its compilerOptions`,
    );
  }
  const converted = ts.convertCompilerOptionsFromJson(raw, root);
  return {
    ...converted.options,
    types: [],
    noLib: true,
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
  };
}

interface Group {
  readonly files: readonly string[];
  readonly packages: readonly string[];
}

function mergeInto(merged: Map<string, Occurrence>, found: Iterable<Occurrence>): void {
  for (const occurrence of found) {
    const key = identityOf(occurrence);
    const earlier = merged.get(key);
    const packages = [
      ...new Set([...(earlier?.packages ?? []), ...occurrence.packages]),
    ].toSorted();
    merged.set(key, { ...occurrence, packages });
  }
}

function walkProgram(
  root: string,
  groups: readonly Group[],
  inScope: (file: string) => boolean,
): readonly Occurrence[] {
  const files = groups.flatMap((group) => group.files);
  if (files.length === 0) return [];
  const program = ts.createProgram(files, compilerOptions(root));
  const merged = new Map<string, Occurrence>();
  for (const group of groups) {
    const reader: Reader = {
      root,
      checker: program.getTypeChecker(),
      inScope,
      visited: new Set(),
      found: new Map(),
      packages: group.packages,
    };
    for (const file of group.files) {
      const source = program.getSourceFile(file);
      if (source !== undefined) readExports(reader, source);
    }
    mergeInto(merged, reader.found.values());
  }
  return [...merged.values()];
}

export interface Published {
  readonly short: string;
  readonly name: string;
  readonly file: string;
  readonly manifest: Json;
  readonly text: string;
}

export function publishedPackages(root: string): readonly Published[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) return [];
  return readdirSync(packages)
    .toSorted()
    .flatMap((folder): readonly Published[] => {
      const file = path.join(packages, folder, 'package.json');
      if (!existsSync(file)) return [];
      const text = readFileSync(file, 'utf8');
      const manifest: unknown = JSON.parse(text);
      if (!isRecord(manifest) || manifest['private'] === true) return [];
      const written = manifest['name'];
      const name = typeof written === 'string' ? written : `${PACKAGE_PREFIX}${folder}`;
      return [{ short: name.replace(PACKAGE_PREFIX, ''), name, file, manifest, text }];
    });
}

function sourceEntries(pkg: Published): readonly string[] {
  const exportMap = pkg.manifest['exports'];
  if (!isRecord(exportMap)) return [];
  return Object.values(exportMap).flatMap((target) => {
    const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
    return typeof source === 'string' ? [path.resolve(path.dirname(pkg.file), source)] : [];
  });
}

export function surfaceOccurrences(root: string): readonly Occurrence[] {
  const groups = publishedPackages(root).map((pkg) => ({
    files: sourceEntries(pkg),
    packages: [pkg.short],
  }));
  return walkProgram(root, groups, (file) => SURFACE_SOURCE.test(file));
}

export function specOccurrences(root: string): readonly Occurrence[] {
  const folder = path.join(root, SPEC_FOLDER);
  if (!existsSync(folder)) return [];
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.d.ts'))
    .toSorted()
    .map((name) => path.join(folder, name));
  return walkProgram(root, [{ files, packages: [] }], (file) => file.startsWith(`${SPEC_FOLDER}/`));
}
