import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { readExportedNames } from './airlocks/kit-reexports-io.ts';
import { parseJson, readText } from './airlocks/script-io.ts';

export interface PackageExports {
  readonly values: readonly string[];
  readonly types: readonly string[];
}

export const WRITE_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/kit-reexports.ts --write';
export const LINE_WIDTH = 100;
export const KIT_PACKAGE_TAGS: readonly string[] = ['type:core', 'type:package', 'type:testkit'];
export const EXIT_OK = 0;
export const EXIT_STALE = 1;
export const EXIT_USAGE = 2;

type Directory = 'value' | 'type';

function renderList(directory: Directory, names: readonly string[], name: string): string {
  const keyword = directory === 'value' ? 'export' : 'export type';
  const oneLine = `${keyword} { ${names.join(', ')} } from '@better-effect/${name}';`;
  if (oneLine.length <= LINE_WIDTH) return `${oneLine}\n`;
  const body = names.map((entry) => `  ${entry},`).join('\n');
  return `${keyword} {\n${body}\n} from '@better-effect/${name}';\n`;
}

export function renderSubpath(name: string, exported: PackageExports): string {
  const values = [...exported.values].toSorted();
  const types = [...exported.types].toSorted();
  if (values.length === 0 && types.length === 0) return 'export {};\n';
  return [
    values.length === 0 ? '' : renderList('value', values, name),
    types.length === 0 ? '' : renderList('type', types, name),
  ].join('');
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readObject(
  root: string,
  relative: string,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const text = await readText(path.join(root, relative), relative);
  if (text.kind !== 'ok') return undefined;
  const parsed = await parseJson(text.value, relative);
  return parsed.kind === 'ok' && isRecord(parsed.value)
    ? Object.fromEntries(Object.entries(parsed.value))
    : undefined;
}

function tagsOf(project: Readonly<Record<string, unknown>>): readonly string[] {
  const tags = project['tags'];
  return Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [];
}

export async function discoverKitPackages(root: string): Promise<readonly string[]> {
  const packages = path.join(root, 'packages');
  const names: string[] = [];
  for (const entry of readdirSync(packages, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const project = await readObject(root, `packages/${entry.name}/project.json`);
    if (project === undefined) continue;
    const tags = tagsOf(project);
    if (!KIT_PACKAGE_TAGS.some((tag) => tags.includes(tag))) continue;
    const manifest = await readObject(root, `packages/${entry.name}/package.json`);
    if (manifest === undefined || manifest['private'] === true) continue;
    names.push(entry.name);
  }
  return names.toSorted();
}

function failureLine(name: string, error: string): void {
  console.error(`kit-reexports: packages/${name}: ${error}`);
}

async function readCurrent(root: string, target: string): Promise<string | undefined> {
  const text = await readText(path.join(root, target), target);
  return text.kind === 'ok' ? text.value : undefined;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const unknown = args.find((arg) => arg !== '--write' && arg !== '--check');
  if (unknown !== undefined) {
    console.error(`kit-reexports: unknown argument ${unknown}`);
    return EXIT_USAGE;
  }
  const write = args.includes('--write');
  const stale: string[] = [];
  for (const name of await discoverKitPackages(cwd)) {
    const exported = await readExportedNames(cwd, name);
    if (exported.kind !== 'ok') {
      failureLine(name, exported.kind === 'failure' ? exported.error.message : 'unreadable');
      return EXIT_STALE;
    }
    const text = renderSubpath(name, exported.value);
    const target = `packages/kit/src/${name}.ts`;
    if (write) {
      const full = path.join(cwd, target);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, text);
      continue;
    }
    const current = await readCurrent(cwd, target);
    if (current !== text) stale.push(target);
  }
  if (write || stale.length === 0) return EXIT_OK;
  for (const target of stale) console.log(`${target}: stale`);
  console.log(WRITE_COMMAND);
  return EXIT_STALE;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
