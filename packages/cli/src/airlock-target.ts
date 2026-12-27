import { dirname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import {
  ModuleResolutionKind,
  findConfigFile,
  flattenDiagnosticMessageText,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from 'typescript';
import type { CompilerOptions, Diagnostic } from 'typescript';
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
      readonly root: string;
      readonly raw: RawConfig;
    };

type FoundConfig = Extract<ProjectConfig, { readonly kind: 'found' }>;
interface RawConfig {
  readonly files?: readonly string[];
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
}

const ROOT_FOLDER = 'airlocks';
const NO_INPUT_CODES: readonly number[] = Object.freeze([18002, 18003]);
const DECLARATION_FILE: RegExp = Object.freeze(/\.d\.[cm]?ts$/u);
const GLOB_PARTS: ReadonlyMap<string, string> = new Map([
  ['**/', '(?:.*/)?'],
  ['**', '.*'],
  ['*', '[^/]*'],
  ['?', '[^/]'],
]);

const slashed = (path: string): string => path.replaceAll('\\', '/');

function stringList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter((item: unknown): item is string => typeof item === 'string');
  return strings.length === value.length ? strings : undefined;
}

function rawConfigOf(value: unknown): RawConfig {
  if (typeof value !== 'object' || value === null) return {};
  const files = stringList(Reflect.get(value, 'files'));
  const include = stringList(Reflect.get(value, 'include'));
  const exclude = stringList(Reflect.get(value, 'exclude'));
  return {
    ...(files === undefined ? {} : { files }),
    ...(include === undefined ? {} : { include }),
    ...(exclude === undefined ? {} : { exclude }),
  };
}

function isUnder(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
}

function unreadable(config: string, diagnostic: Diagnostic): ProjectConfig {
  const message = flattenDiagnosticMessageText(diagnostic.messageText, '\n');
  return { kind: 'unreadable', reason: `${config} cannot be read: ${message}` };
}

function readConfig(config: string): ProjectConfig {
  const loaded = readConfigFile(config, (path) => sys.readFile(path));
  if (loaded.error !== undefined) return unreadable(config, loaded.error);
  const parsed = parseJsonConfigFileContent(loaded.config, sys, dirname(config), undefined, config);
  const problem = parsed.errors.find(({ code }) => !NO_INPUT_CODES.includes(code));
  if (problem !== undefined) return unreadable(config, problem);
  return {
    kind: 'found',
    options: parsed.options,
    files: parsed.fileNames.map(slashed).filter((file) => !DECLARATION_FILE.test(file)),
    root: slashed(dirname(config)),
    raw: rawConfigOf(parsed.raw),
  };
}

function configOf(path: string, known: Map<string, ProjectConfig>): ProjectConfig {
  const config = findConfigFile(dirname(path), (candidate) => sys.fileExists(candidate));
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

function globMatches(file: string, pattern: string): boolean {
  const normalized = slashed(pattern).replace(/^\.\//u, '');
  const expanded =
    /\.[cm]?[jt]sx?$/u.test(normalized) || normalized.includes('*')
      ? normalized
      : `${normalized}/**/*`;
  const escaped = expanded.replace(/[.+^${}()|[\]\\]/gu, '\\$&');
  const expression = escaped.replaceAll(
    /\*\*\/|\*\*|\*|\?/gu,
    (wildcard) => GLOB_PARTS.get(wildcard) ?? wildcard,
  );
  return new RegExp(`^${expression}$`, 'u').test(file);
}

function selectedCandidate(config: FoundConfig, file: string): boolean {
  const { root, raw } = config;
  const candidate = slashed(file);
  const listed = raw.files?.map((path) => slashed(resolve(root, path)));
  if (listed !== undefined) return listed.includes(candidate);
  const relativeFile = slashed(relative(root, candidate));
  const includes = raw.include ?? ['**/*'];
  const excludes = [
    ...(raw.exclude ?? ['node_modules', 'bower_components', 'jspm_packages']),
    ...(config.options.outDir === undefined
      ? []
      : [slashed(relative(root, config.options.outDir))]),
  ];
  return (
    includes.some((pattern) => globMatches(relativeFile, pattern)) &&
    !excludes.some((pattern) => globMatches(relativeFile, pattern))
  );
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
