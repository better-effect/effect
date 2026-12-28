import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import ts, {
  ModuleKind,
  ModuleResolutionKind,
  findConfigFile,
  flattenDiagnosticMessageText,
  isImportDeclaration,
  parseConfigFileTextToJson,
  parseJsonConfigFileContent,
  readConfigFile,
  resolveModuleName,
  sys,
} from 'typescript';
import type { CompilerOptions, Diagnostic, ParseConfigHost, SourceFile } from 'typescript';
import { styleOf } from './airlock-lift.ts';
import { NO_RETRY_FILE } from './no-retry-helper.ts';
import { relativeSpecifier } from './repair-spec-text.ts';
import type { ImportExtension } from './types.ts';

export type AirlockTarget =
  | { readonly kind: 'folder'; readonly folder: string; readonly style: ImportExtension }
  | { readonly kind: 'inline'; readonly reason: string };

export type ProjectConfig =
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly reason: string }
  | {
      readonly kind: 'found';
      readonly options: CompilerOptions;
      readonly files: readonly string[];
      readonly path: string;
    };

type FoundConfig = Extract<ProjectConfig, { readonly kind: 'found' }>;

interface DirectoryEntries {
  readonly files: readonly string[];
  readonly directories: readonly string[];
}

type UntypedCompilerMatchFiles = (
  path: string,
  extensions: readonly string[],
  excludes: readonly string[] | undefined,
  includes: readonly string[],
  useCaseSensitiveFileNames: boolean,
  currentDirectory: string,
  depth: number | undefined,
  entriesOf: (directory: string) => DirectoryEntries,
  realpath: (path: string) => string,
) => readonly string[];

const ROOT_FOLDER = 'airlocks';
const NO_INPUT_CODES: readonly number[] = Object.freeze([18002, 18003]);
const DECLARATION_FILE: RegExp = Object.freeze(/\.d\.[cm]?ts$/u);

const slashed = (path: string): string => path.replaceAll('\\', '/');

const isMatchFiles = (value: unknown): value is UntypedCompilerMatchFiles =>
  typeof value === 'function';

const readText = (path: string): string | undefined => sys.readFile(path);

const hasFile = (path: string): boolean => sys.fileExists(path);

function isUnder(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
}

function unreadable(config: string, diagnostic: Diagnostic): ProjectConfig {
  const message = flattenDiagnosticMessageText(diagnostic.messageText, '\n');
  return { kind: 'unreadable', reason: `${config} cannot be read: ${message}` };
}

function readConfig(config: string): ProjectConfig {
  const loaded = readConfigFile(config, readText);
  if (loaded.error !== undefined) return unreadable(config, loaded.error);
  const parsed = parseJsonConfigFileContent(loaded.config, sys, dirname(config), undefined, config);
  const problem = parsed.errors.find(({ code }) => !NO_INPUT_CODES.includes(code));
  if (problem !== undefined) return unreadable(config, problem);
  return {
    kind: 'found',
    options: parsed.options,
    files: parsed.fileNames.map(slashed).filter((file) => !DECLARATION_FILE.test(file)),
    path: config,
  };
}

function configOf(path: string, known: Map<string, ProjectConfig>): ProjectConfig {
  const config = findConfigFile(dirname(path), hasFile);
  if (config === undefined) return { kind: 'missing' };
  const found = known.get(config) ?? readConfig(config);
  known.set(config, found);
  return found;
}

function sharedFolder(files: readonly string[], start: string = files[0] ?? '/'): string {
  const folder = posix.dirname(start);
  const isShared = folder === start || files.every((file) => isUnder(file, folder));
  return isShared ? folder : sharedFolder(files, folder);
}

const treeHoldingOnly =
  (file: string) =>
  (directory: string): DirectoryEntries => {
    const below = relative(resolve(directory), file);
    const [first = '', ...rest] = slashed(below).split('/');
    const isInside = first !== '' && first !== '..' && !isAbsolute(below);
    return {
      files: isInside && rest.length === 0 ? [first] : [],
      directories: isInside && rest.length > 0 ? [first] : [],
    };
  };

function selectedCandidate({ path }: FoundConfig, file: string): boolean {
  const matchFiles: unknown = Reflect.get(ts, 'matchFiles');
  if (!isMatchFiles(matchFiles)) return false;
  const candidate = resolve(file);
  const isCaseSensitive = sys.useCaseSensitiveFileNames;
  const host: ParseConfigHost = {
    useCaseSensitiveFileNames: isCaseSensitive,
    fileExists: hasFile,
    readFile: readText,
    readDirectory: (root, extensions, excludes, includes, depth) =>
      matchFiles(
        root,
        extensions,
        excludes,
        includes,
        isCaseSensitive,
        sys.getCurrentDirectory(),
        depth,
        treeHoldingOnly(candidate),
        (name) => name,
      ),
  };
  const loaded = readConfigFile(path, readText);
  const parsed = parseJsonConfigFileContent(loaded.config, host, dirname(path), undefined, path);
  return parsed.fileNames.some((name) => resolve(name) === candidate);
}

function nodeNextUsesEsm(folder: string): boolean {
  let directory = resolve(folder);
  while (directory !== dirname(directory)) {
    const manifest = join(directory, 'package.json');
    if (hasFile(manifest)) {
      const text = readText(manifest);
      if (text === undefined) return false;
      const parsed = parseConfigFileTextToJson(manifest, text);
      const config: unknown = parsed.config;
      return (
        parsed.error === undefined &&
        typeof config === 'object' &&
        config !== null &&
        'type' in config &&
        config.type === 'module'
      );
    }
    const parent = dirname(directory);
    directory = parent;
  }
  return false;
}

function moduleAcceptsHelper(config: FoundConfig, folder: string): boolean {
  const { module } = config.options;
  const usesNodeModuleRules =
    module === ModuleKind.Node16 ||
    module === ModuleKind.Node18 ||
    module === ModuleKind.Node20 ||
    module === ModuleKind.NodeNext;
  return !usesNodeModuleRules || nodeNextUsesEsm(dirname(join(folder, NO_RETRY_FILE)));
}

function compilerAccepts(config: FoundConfig, folder: string, isDetected: boolean): boolean {
  const { options, files } = config;
  const isFixed = options.composite === true || files.length === 0;
  if (isFixed && !isDetected) return false;
  if (!moduleAcceptsHelper(config, folder)) return false;
  if (options.composite === true && !selectedCandidate(config, join(folder, NO_RETRY_FILE))) {
    return false;
  }
  if (options.rootDir !== undefined) return isUnder(folder, slashed(options.rootDir));
  if (isFixed || options.noEmit === true) return true;
  return isUnder(folder, sharedFolder(files));
}

function insideProject(cwd: string, border: string): string | undefined {
  const folder = slashed(relative(cwd, resolve(cwd, slashed(border))));
  const isOutside = folder === '..' || folder.startsWith('../') || isAbsolute(folder);
  return folder === '' || isOutside || folder.split('/').includes('*') ? undefined : folder;
}

function candidatesOf(cwd: string, borders: readonly string[]): readonly string[] {
  const allowed = borders.flatMap((border) => insideProject(cwd, border) ?? []);
  return [...new Set(allowed.includes(ROOT_FOLDER) ? [ROOT_FOLDER, ...allowed] : allowed)];
}

function defaultStyle(config: ProjectConfig): ImportExtension {
  if (config.kind !== 'found') return '.ts';
  const { allowImportingTsExtensions, moduleResolution, rewriteRelativeImportExtensions } =
    config.options;
  if (allowImportingTsExtensions === true || rewriteRelativeImportExtensions === true) return '.ts';
  return moduleResolution === ModuleResolutionKind.Bundler ? '' : '.js';
}

function resolvesToHelper(
  caller: string,
  folder: string,
  style: ImportExtension,
  options: CompilerOptions,
): boolean {
  const helper = posix.join(folder, NO_RETRY_FILE);
  const specifier = relativeSpecifier(caller, helper, style);
  const { resolvedModule } = resolveModuleName(specifier, caller, options, {
    fileExists: (name) => slashed(name) === helper || hasFile(name),
    readFile: readText,
  });
  return resolvedModule !== undefined && slashed(resolvedModule.resolvedFileName) === helper;
}

export function airlockTargetOf(
  cwd: string,
  file: string,
  borders: readonly string[],
  known: Map<string, ProjectConfig> = new Map(),
  source?: SourceFile,
): AirlockTarget {
  const caller = slashed(resolve(cwd, file));
  const config = configOf(caller, known);
  if (config.kind === 'unreadable') return { kind: 'inline', reason: config.reason };
  const [first] = borders;
  const detected = first === undefined ? undefined : insideProject(cwd, first);
  const imports = source?.statements.filter(isImportDeclaration) ?? [];
  const style = styleOf(imports, defaultStyle(config));
  const folder = candidatesOf(cwd, borders).find((candidate) => {
    if (config.kind === 'missing') return true;
    const path = slashed(resolve(cwd, candidate));
    return (
      compilerAccepts(config, path, candidate === detected) &&
      resolvesToHelper(caller, path, style, config.options)
    );
  });
  return folder === undefined
    ? { kind: 'inline', reason: 'no airlock folder suits both the lint rule and tsconfig.json' }
    : { kind: 'folder', folder, style };
}
