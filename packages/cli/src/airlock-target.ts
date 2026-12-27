import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import ts, {
  ModuleResolutionKind,
  findConfigFile,
  flattenDiagnosticMessageText,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from 'typescript';
import type { CompilerOptions, Diagnostic, ParseConfigHost } from 'typescript';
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

function compilerAccepts(config: FoundConfig, folder: string, isDetected: boolean): boolean {
  const { options, files } = config;
  const isFixed = options.composite === true || files.length === 0;
  if (isFixed && !isDetected) return false;
  if (options.composite === true && !selectedCandidate(config, join(folder, 'no-retry.ts'))) {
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

export function airlockTargetOf(
  cwd: string,
  file: string,
  borders: readonly string[],
  known: Map<string, ProjectConfig> = new Map(),
): AirlockTarget {
  const config = configOf(resolve(cwd, file), known);
  if (config.kind === 'unreadable') return { kind: 'inline', reason: config.reason };
  const [first] = borders;
  const detected = first === undefined ? undefined : insideProject(cwd, first);
  const folder = candidatesOf(cwd, borders).find(
    (candidate) =>
      config.kind === 'missing' ||
      compilerAccepts(config, slashed(resolve(cwd, candidate)), candidate === detected),
  );
  return folder === undefined
    ? { kind: 'inline', reason: 'no airlock folder suits both the lint rule and tsconfig.json' }
    : { kind: 'folder', folder, style: defaultStyle(config) };
}
