import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseSource } from '@better-effect/tools-io/typescript-source';
import ts from 'typescript';
import {
  ATTRIBUTES_FILE,
  configOf,
  generatedRules,
  isConfigFile,
  MANIFEST_FILE,
  parsedFile,
  PROJECT_FILE,
} from './configs.ts';
import type { ParsedFile } from './configs.ts';
import type { PlanReadersError } from './errors.ts';
import type { Sources } from './plan-readers.ts';

export interface Binding {
  readonly name: string;
  readonly as: string;
}

export interface Edge {
  readonly from: string;
  readonly to: string;
  readonly kind: 'import' | 'reexport';
  readonly specifier: string;
  readonly bindings: readonly Binding[];
}

export interface ConfigFile {
  readonly path: string;
  readonly names: readonly string[];
  readonly excludes: readonly string[];
}

export interface GeneratedRule {
  readonly pattern: string;
  readonly generator: string;
  readonly scripts: readonly string[];
}

export interface RepositoryIndex {
  readonly tracked: ReadonlySet<string>;
  readonly edges: readonly Edge[];
  readonly exports: ReadonlyMap<string, readonly string[]>;
  readonly words: ReadonlyMap<string, ReadonlySet<string>>;
  readonly configs: readonly ConfigFile[];
  readonly generated: readonly GeneratedRule[];
  readonly entries: ReadonlyMap<string, string>;
  readonly mentions: ReadonlyMap<string, readonly string[]>;
}

const SOURCE_CONDITION = '@better-effect/source';
const SKIPPED: Readonly<RegExp> = Object.freeze(/(?:^|\/)(?:node_modules|out-tsc|dist)(?:\/|$)/);
const SOURCE_FILE: Readonly<RegExp> = Object.freeze(/\.(?:ts|tsx|mts)$/);
const SPEC_SUFFIX = '.spec.ts';
const WORD_SPLIT: Readonly<RegExp> = Object.freeze(/[^A-Za-z0-9_$]+/u);
const DEFAULT_NAME = 'default';
export const EVERY_NAME = '*';
const EVERY_BINDING: readonly Binding[] = Object.freeze([
  Object.freeze({ name: EVERY_NAME, as: EVERY_NAME }),
]);
const TOOL_CONFIG: Readonly<RegExp> = Object.freeze(/(?:^|\/)config\/.+\.json$/);
const SCRIPT_FOLDERS: Readonly<RegExp> = Object.freeze(/(?:^|\/)(?:test|scripts)\//);
const FOLDER_DEPTH = 3;

interface Request {
  readonly specifier: string;
  readonly kind: Edge['kind'];
  readonly bindings: readonly Binding[];
}

interface Parsed {
  readonly requests: readonly Request[];
  readonly names: readonly string[];
  readonly literals: readonly string[];
}

interface Packages {
  readonly files: ReadonlyMap<string, string>;
  readonly entries: ReadonlyMap<string, string>;
}

interface Sourced {
  readonly edges: readonly Edge[];
  readonly names: ReadonlyMap<string, readonly string[]>;
  readonly words: ReadonlyMap<string, ReadonlySet<string>>;
  readonly literals: ReadonlyMap<string, readonly string[]>;
}

function literalOf(node: ts.Node | undefined): string | undefined {
  return node !== undefined && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function isLoader(node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return true;
  return ts.isIdentifier(callee) && callee.text === 'require';
}

function elementBindings(
  elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
): readonly Binding[] {
  return elements.map(({ name, propertyName }) => ({
    name: (propertyName ?? name).text,
    as: name.text,
  }));
}

function importBindings({ importClause }: ts.ImportDeclaration): readonly Binding[] {
  if (importClause === undefined) return [];
  const own =
    importClause.name === undefined ? [] : [{ name: DEFAULT_NAME, as: importClause.name.text }];
  const named = importClause.namedBindings;
  if (named === undefined) return own;
  if (ts.isNamedImports(named)) return [...own, ...elementBindings(named.elements)];
  return [...own, { name: EVERY_NAME, as: named.name.text }];
}

function exportBindings({ exportClause }: ts.ExportDeclaration): readonly Binding[] {
  if (exportClause === undefined) return EVERY_BINDING;
  return ts.isNamespaceExport(exportClause)
    ? [{ name: EVERY_NAME, as: exportClause.name.text }]
    : elementBindings(exportClause.elements);
}

function requestOf(node: ts.Node): Request | undefined {
  if (ts.isImportDeclaration(node)) {
    const specifier = literalOf(node.moduleSpecifier);
    if (specifier === undefined) return undefined;
    return { specifier, kind: 'import', bindings: importBindings(node) };
  }
  if (ts.isExportDeclaration(node)) {
    const specifier = literalOf(node.moduleSpecifier);
    if (specifier === undefined) return undefined;
    return { specifier, kind: 'reexport', bindings: exportBindings(node) };
  }
  if (!ts.isCallExpression(node) || !isLoader(node)) return undefined;
  const specifier = literalOf(node.arguments[0]);
  if (specifier === undefined) return undefined;
  return { specifier, kind: 'import', bindings: EVERY_BINDING };
}

function requestsOf(source: ts.SourceFile): readonly Request[] {
  const found: Request[] = [];
  const visit = (node: ts.Node): void => {
    const request = requestOf(node);
    if (request !== undefined) found.push(request);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function pathLiterals(source: ts.SourceFile): readonly string[] {
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    const text = literalOf(node);
    if (text?.includes('/') === true && !/\s/.test(text)) found.add(text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...found];
}

function jsonLiterals(text: string): readonly string[] {
  return [...text.matchAll(/"([^"\s]+\/[^"\s]+)"/g)].map((found) => found[1] ?? '');
}

function foldersOf(tracked: ReadonlySet<string>): ReadonlySet<string> {
  const folders = new Set<string>();
  for (const file of tracked) {
    const parts = file.split('/').slice(0, -1);
    for (let depth = FOLDER_DEPTH; depth <= parts.length; depth += 1) {
      folders.add(parts.slice(0, depth).join('/'));
    }
  }
  return folders;
}

function mentionsOf(
  literals: ReadonlyMap<string, readonly string[]>,
  tracked: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const folders = foldersOf(tracked);
  const found = new Map<string, Set<string>>();
  for (const [file, texts] of literals) {
    for (const text of texts) {
      const from = text.startsWith('.') ? path.posix.dirname(file) : '';
      const target = path.posix.join(from, text).replace(/\/$/, '');
      if (!tracked.has(target) && !folders.has(target)) continue;
      const files = found.get(target) ?? new Set();
      found.set(target, files.add(file));
    }
  }
  return new Map([...found].map(([target, files]) => [target, [...files].toSorted()]));
}

function bindingNames(name: ts.BindingName): readonly string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? bindingNames(element.name) : [],
  );
}

function modifierKinds(node: ts.Node): readonly ts.SyntaxKind[] {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return (modifiers ?? []).map((modifier) => modifier.kind);
}

function clauseNames(node: ts.ExportDeclaration): readonly string[] {
  const clause = node.exportClause;
  if (clause === undefined) return [];
  if (ts.isNamespaceExport(clause)) return [clause.name.text];
  return clause.elements.map((element) => element.name.text);
}

function declaredNames(node: ts.Statement): readonly string[] {
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.flatMap((entry) => bindingNames(entry.name));
  }
  const name = ts.getNameOfDeclaration(ts.isDeclarationStatement(node) ? node : undefined);
  return name !== undefined && ts.isIdentifier(name) ? [name.text] : [];
}

function namesOf(node: ts.Statement): readonly string[] {
  if (ts.isExportDeclaration(node)) return clauseNames(node);
  if (ts.isExportAssignment(node)) return [DEFAULT_NAME];
  const kinds = modifierKinds(node);
  if (!kinds.includes(ts.SyntaxKind.ExportKeyword)) return [];
  if (kinds.includes(ts.SyntaxKind.DefaultKeyword)) return [DEFAULT_NAME];
  return declaredNames(node);
}

function starsOf(source: ts.SourceFile): readonly string[] {
  return source.statements
    .filter((node) => ts.isExportDeclaration(node))
    .filter((node) => node.exportClause === undefined)
    .map((node) => literalOf(node.moduleSpecifier))
    .filter((specifier) => specifier !== undefined);
}

function parsedOf(file: string, text: string): Parsed & { readonly stars: readonly string[] } {
  const source = parseSource(file, text);
  return {
    requests: requestsOf(source),
    names: source.statements.flatMap((node) => namesOf(node)),
    stars: starsOf(source),
    literals: SCRIPT_FOLDERS.test(file) ? pathLiterals(source) : [],
  };
}

function exportTargets(manifest: ParsedFile): readonly (readonly [string, string])[] {
  const { name, exports: published } = manifest.value;
  if (typeof name !== 'string' || !isRecord(published)) return [];
  const folder = path.posix.dirname(manifest.path);
  return Object.entries(published).flatMap(([key, target]) => {
    const source = isRecord(target) ? target[SOURCE_CONDITION] : undefined;
    if (!key.startsWith('.') || typeof source !== 'string') return [];
    return [[`${name}${key.slice(1)}`, path.posix.join(folder, source)] as const];
  });
}

function packagesOf(manifests: readonly ParsedFile[], tracked: ReadonlySet<string>): Packages {
  const files = new Map<string, string>();
  const entries = new Map<string, string>();
  for (const manifest of manifests) {
    const name = manifest.value['name'];
    for (const [specifier, file] of exportTargets(manifest)) {
      files.set(specifier, file);
      if (specifier === name && tracked.has(file)) {
        entries.set(path.posix.dirname(manifest.path), file);
      }
    }
  }
  return { files, entries };
}

function patternTarget(specifier: string, packages: Packages): string | undefined {
  for (const [key, file] of packages.files) {
    const [before = '', after] = key.split('*');
    if (after === undefined || !specifier.startsWith(before)) continue;
    if (!specifier.endsWith(after)) continue;
    return file.replace('*', specifier.slice(before.length, specifier.length - after.length));
  }
  return undefined;
}

function relativeCandidates(file: string, specifier: string): readonly string[] {
  const base = path.posix.join(path.posix.dirname(file), specifier);
  const source = base
    .replace(/\.js$/, '.ts')
    .replace(/\.mjs$/, '.mts')
    .replace(/\.jsx$/, '.tsx');
  return [base, source, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}/index.ts`];
}

function resolve(
  file: string,
  specifier: string,
  packages: Packages,
  tracked: ReadonlySet<string>,
): string | undefined {
  if (specifier.startsWith('.')) {
    return relativeCandidates(file, specifier).find((candidate) => tracked.has(candidate));
  }
  const target = packages.files.get(specifier) ?? patternTarget(specifier, packages);
  return target !== undefined && tracked.has(target) ? target : undefined;
}

function allNames(
  file: string,
  own: ReadonlyMap<string, readonly string[]>,
  stars: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const names = new Set(own.get(file));
  const queue = [...(stars.get(file) ?? [])];
  const visited = new Set([file]);
  for (const target of queue) {
    if (visited.has(target)) continue;
    visited.add(target);
    for (const name of own.get(target) ?? []) {
      if (name !== DEFAULT_NAME) names.add(name);
    }
    queue.push(...(stars.get(target) ?? []));
  }
  return [...names].toSorted();
}

function compareEdges(left: Edge, right: Edge): number {
  const byFrom = left.from.localeCompare(right.from, 'en');
  if (byFrom !== 0) return byFrom;
  const byTo = left.to.localeCompare(right.to, 'en');
  if (byTo !== 0) return byTo;
  return left.specifier.localeCompare(right.specifier, 'en');
}

function sourcedOf(
  texts: ReadonlyMap<string, string>,
  packages: Packages,
  tracked: ReadonlySet<string>,
): Sourced {
  const edges: Edge[] = [];
  const own = new Map<string, readonly string[]>();
  const stars = new Map<string, readonly string[]>();
  const words = new Map<string, ReadonlySet<string>>();
  const literals = new Map<string, readonly string[]>();
  for (const [file, text] of texts) {
    const parsed = parsedOf(file, text);
    literals.set(file, parsed.literals);
    for (const { specifier, kind, bindings } of parsed.requests) {
      const to = resolve(file, specifier, packages, tracked);
      if (to !== undefined) edges.push({ from: file, to, kind, specifier, bindings });
    }
    own.set(file, parsed.names);
    const targets = parsed.stars.map((star) => resolve(file, star, packages, tracked));
    stars.set(
      file,
      targets.filter((target) => target !== undefined),
    );
    if (file.endsWith(SPEC_SUFFIX)) {
      words.set(file, new Set(text.split(WORD_SPLIT).filter((word) => word !== '')));
    }
  }
  const names = new Map([...own.keys()].map((file) => [file, allNames(file, own, stars)]));
  return { edges: edges.toSorted(compareEdges), names, words, literals };
}

function readAll(
  root: string,
  files: readonly string[],
  sources: Sources,
): Op<ReadonlyMap<string, string>, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('read-all')(async (ctx) => {
    const texts = new Map<string, string>();
    for (const file of files) {
      texts.set(file, await ctx.use(sources.readText(path.join(root, file))));
    }
    return texts;
  });
}

function readParsedFiles(
  root: string,
  files: readonly string[],
  sources: Sources,
): Op<readonly ParsedFile[], PlanReadersError> {
  return op<{ errors: PlanReadersError }>('read-parsed-files')(async (ctx) => {
    const texts = await ctx.use(readAll(root, files, sources));
    return [...texts].map(([file, text]) => parsedFile(file, text));
  });
}

export function readRepository(
  root: string,
  sources: Sources,
): Op<RepositoryIndex, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('read-repository')(async (ctx) => {
    const listed = await ctx.use(sources.trackedPaths(root));
    const tracked: ReadonlySet<string> = new Set(listed);
    const files = listed.filter((file) => !SKIPPED.test(file)).toSorted();
    const manifestFiles = files.filter((file) => path.posix.basename(file) === MANIFEST_FILE);
    const manifests = await ctx.use(readParsedFiles(root, manifestFiles, sources));
    const configFiles = files.filter((file) => isConfigFile(file));
    const configs = await ctx.use(readParsedFiles(root, configFiles, sources));
    const attributes = await ctx.use(
      readAll(
        root,
        files.filter((file) => file === ATTRIBUTES_FILE),
        sources,
      ),
    );
    const texts = await ctx.use(
      readAll(
        root,
        files.filter((file) => SOURCE_FILE.test(file)),
        sources,
      ),
    );
    const toolConfigs = await ctx.use(
      readAll(
        root,
        files.filter((file) => TOOL_CONFIG.test(file)),
        sources,
      ),
    );
    const packages = packagesOf(manifests, tracked);
    const sourced = sourcedOf(texts, packages, tracked);
    const projects = configs.filter((config) => path.posix.basename(config.path) === PROJECT_FILE);
    return {
      tracked,
      edges: sourced.edges,
      exports: sourced.names,
      words: sourced.words,
      configs: configs.map((config) => configOf(config, tracked)),
      generated: generatedRules(attributes.get(ATTRIBUTES_FILE) ?? '', {
        tracked,
        projects,
        manifests,
      }),
      entries: packages.entries,
      mentions: mentionsOf(
        new Map([
          ...sourced.literals,
          ...[...toolConfigs].map(([file, text]) => [file, jsonLiterals(text)] as const),
        ]),
        tracked,
      ),
    };
  });
}
