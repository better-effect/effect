import path from 'node:path';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import ts from 'typescript';
import type { ConfigFile, GeneratedRule } from './repository.ts';

export interface ParsedFile {
  readonly path: string;
  readonly value: Readonly<Record<string, unknown>>;
}

export interface Workspace {
  readonly tracked: ReadonlySet<string>;
  readonly projects: readonly ParsedFile[];
  readonly manifests: readonly ParsedFile[];
}

interface Command {
  readonly text: string;
  readonly folder: string;
}

export const PROJECT_FILE = 'project.json';
export const MANIFEST_FILE = 'package.json';
export const ATTRIBUTES_FILE = '.gitattributes';
export const API_REPORT_GENERATOR = 'nx:api-report-write';
export const DOC_PAGES_GENERATOR = 'nx:doc-pages';
const TSCONFIG_NAME: Readonly<RegExp> = Object.freeze(/^tsconfig.*\.json$/);
const PROJECT_ROOT = '{projectRoot}/';
const WORKSPACE_ROOT = '{workspaceRoot}/';
const GENERATED_ATTRIBUTE = 'linguist-generated=true';
const GENERATOR_PREFIX = 'generator=';
const TARGET_PREFIX = 'nx:';
const SCRIPT_PREFIX = 'script:';
const EVERY_FILE = '**/*';
const SPACES: Readonly<RegExp> = Object.freeze(/\s+/);

export function isConfigFile(file: string): boolean {
  const name = path.posix.basename(file);
  return name === PROJECT_FILE || TSCONFIG_NAME.test(name);
}

export function parsedFile(file: string, text: string): ParsedFile {
  const value: unknown = ts.parseConfigFileTextToJson(file, text).config;
  return { path: file, value: isRecord(value) ? value : {} };
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function listOf(value: unknown): readonly unknown[] {
  return isArray(value) ? value : [];
}

function stringsOf(values: readonly unknown[]): readonly string[] {
  return values.filter((value) => typeof value === 'string');
}

function leaves(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (isArray(value)) return value.flatMap((entry) => leaves(entry));
  return isRecord(value) ? Object.values(value).flatMap((entry) => leaves(entry)) : [];
}

function wordsOf(text: string): readonly string[] {
  return text
    .split(SPACES)
    .map((word) => word.replaceAll(/^["']|["']$/g, ''))
    .filter((word) => word !== '');
}

function candidatesOf(word: string, folder: string): readonly string[] {
  if (word.startsWith(PROJECT_ROOT)) {
    return [path.posix.join(folder, word.slice(PROJECT_ROOT.length))];
  }
  if (word.startsWith(WORKSPACE_ROOT)) {
    return [path.posix.normalize(word.slice(WORKSPACE_ROOT.length))];
  }
  return [path.posix.normalize(word), path.posix.join(folder, word)];
}

function resolveWord(
  word: string,
  folder: string,
  tracked: ReadonlySet<string>,
): string | undefined {
  return candidatesOf(word, folder).find((candidate) => tracked.has(candidate));
}

function sortedSet(values: readonly (string | undefined)[]): readonly string[] {
  return [...new Set(values.filter((value) => value !== undefined))].toSorted();
}

function projectNames(config: ParsedFile, tracked: ReadonlySet<string>): readonly string[] {
  const folder = path.posix.dirname(config.path);
  return sortedSet(
    leaves(config.value)
      .flatMap((text) => wordsOf(text))
      .map((word) => resolveWord(word, folder, tracked)),
  );
}

function sourceGlob(folder: string, entry: string): string {
  const joined = path.posix.join(folder, entry);
  const isFolder = !/[*?]/.test(entry) && path.posix.extname(entry) === '';
  return isFolder ? path.posix.join(joined, EVERY_FILE) : joined;
}

function referenced(
  value: string,
  folder: string,
  tracked: ReadonlySet<string>,
): string | undefined {
  const joined = path.posix.join(folder, value);
  return [joined, `${joined}.json`, path.posix.join(joined, 'tsconfig.json')].find((candidate) =>
    tracked.has(candidate),
  );
}

function tsconfigNames(config: ParsedFile, tracked: ReadonlySet<string>): readonly string[] {
  const folder = path.posix.dirname(config.path);
  const { value } = config;
  const included = stringsOf(listOf(value['include'])).map((entry) => sourceGlob(folder, entry));
  const files = stringsOf(listOf(value['files'])).map((entry) => path.posix.join(folder, entry));
  const bases = typeof value['extends'] === 'string' ? [value['extends']] : value['extends'];
  const references = listOf(value['references']).map((entry) => recordOf(entry)['path']);
  const linked = stringsOf([...listOf(bases), ...references]).map((entry) =>
    referenced(entry, folder, tracked),
  );
  return sortedSet([...included, ...files, ...linked]);
}

export function configOf(config: ParsedFile, tracked: ReadonlySet<string>): ConfigFile {
  if (path.posix.basename(config.path) === PROJECT_FILE) {
    return { path: config.path, names: projectNames(config, tracked), excludes: [] };
  }
  const folder = path.posix.dirname(config.path);
  const excludes = stringsOf(listOf(config.value['exclude'])).map((entry) =>
    sourceGlob(folder, entry),
  );
  return {
    path: config.path,
    names: tsconfigNames(config, tracked),
    excludes: sortedSet(excludes),
  };
}

function targetCommands(project: ParsedFile, target: string): readonly Command[] {
  const found = recordOf(recordOf(project.value['targets'])[target]);
  const options = recordOf(found['options']);
  const listed = listOf(options['commands']).map((entry) =>
    typeof entry === 'string' ? entry : recordOf(entry)['command'],
  );
  const folder = path.posix.dirname(project.path);
  return stringsOf([found['command'], options['command'], ...listed]).map((text) => ({
    text,
    folder,
  }));
}

function manifestCommands(spec: string, workspace: Workspace): readonly Command[] {
  const split = spec.indexOf(':');
  const file = spec.slice(0, split);
  const manifest = workspace.manifests.find((candidate) => candidate.path === file);
  const text = recordOf(manifest?.value['scripts'])[spec.slice(split + 1)];
  return typeof text === 'string' ? [{ text, folder: path.posix.dirname(file) }] : [];
}

function initialCommands(generator: string, workspace: Workspace): readonly Command[] {
  if (generator === API_REPORT_GENERATOR || generator === DOC_PAGES_GENERATOR) return [];
  if (generator.startsWith(SCRIPT_PREFIX)) {
    return manifestCommands(generator.slice(SCRIPT_PREFIX.length), workspace);
  }
  if (!generator.startsWith(TARGET_PREFIX)) return [];
  const target = generator.slice(TARGET_PREFIX.length);
  return workspace.projects.flatMap((project) => targetCommands(project, target));
}

function runReferences(words: readonly string[]): readonly string[] {
  return words.filter((_word, at) => words[at - 2] === 'nx' && words[at - 1] === 'run');
}

function followed(
  words: readonly string[],
  workspace: Workspace,
  visited: Set<string>,
): readonly Command[] {
  const found: Command[] = [];
  for (const reference of runReferences(words)) {
    const [name, target = ''] = reference.split(':');
    const key = `${name ?? ''}:${target}`;
    if (visited.has(key)) continue;
    visited.add(key);
    const project = workspace.projects.find((candidate) => candidate.value['name'] === name);
    if (project !== undefined) found.push(...targetCommands(project, target));
  }
  return found;
}

function scriptsOf(generator: string, workspace: Workspace): readonly string[] {
  const queue = [...initialCommands(generator, workspace)];
  const visited = new Set<string>();
  const scripts: (string | undefined)[] = [];
  for (const command of queue) {
    const words = wordsOf(command.text);
    for (const word of words.filter((candidate) => candidate.endsWith('.ts'))) {
      scripts.push(resolveWord(word, command.folder, workspace.tracked));
    }
    queue.push(...followed(words, workspace, visited));
  }
  return sortedSet(scripts);
}

function ruleOf(line: string, workspace: Workspace): GeneratedRule | undefined {
  const [pattern, ...attributes] = wordsOf(line);
  const found = attributes.find((attribute) => attribute.startsWith(GENERATOR_PREFIX));
  if (pattern === undefined || pattern.startsWith('#') || found === undefined) return undefined;
  if (!attributes.includes(GENERATED_ATTRIBUTE)) return undefined;
  const generator = found.slice(GENERATOR_PREFIX.length);
  return {
    pattern: pattern.replace(/^\//, ''),
    generator,
    scripts: scriptsOf(generator, workspace),
  };
}

export function generatedRules(text: string, workspace: Workspace): readonly GeneratedRule[] {
  return text
    .split('\n')
    .map((line) => ruleOf(line.trim(), workspace))
    .filter((rule) => rule !== undefined)
    .toSorted((left, right) => left.pattern.localeCompare(right.pattern, 'en'));
}
