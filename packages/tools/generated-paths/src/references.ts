import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { readJsonFile, readText } from '@better-effect/tools-io/script-io';
import { GATE_ATTRIBUTE, GENERATOR_ATTRIBUTE } from './generated-paths-attributes.ts';
import type { GeneratedPattern } from './generated-paths-attributes.ts';
import type { GeneratedPathsSettings } from './settings.ts';

export const GENERATOR_FORMS =
  'nx:<target>, script:<path of package.json>:<script>, tool:pnpm, tool:rstest, tool:nx';
export const GATE_FORMS =
  'spec:<path>, ci:<fragment of ci.yml or its setup action>, check:<target>';

type JSONRecord = Readonly<Record<string, unknown>>;

export const EXTERNAL_TOOLS: Readonly<Record<string, (manifest: JSONRecord) => boolean>> =
  Object.freeze({
    pnpm: (manifest) => String(manifest['packageManager']).startsWith('pnpm@'),
    rstest: (manifest) => '@rstest/core' in recordOf(manifest['devDependencies']),
    nx: (manifest) => 'nx' in recordOf(manifest['devDependencies']),
  });

interface Repository {
  readonly settings: GeneratedPathsSettings;
  readonly root: string;
  readonly manifest: JSONRecord;
  readonly targets: ReadonlySet<string>;
  readonly workflow: string;
}

export function recordOf(value: unknown): JSONRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

async function readOptionalJSON(file: string): Promise<JSONRecord> {
  const loaded = await readJsonFile(file, file);
  return loaded.kind === 'ok' ? recordOf(loaded.value) : {};
}

async function targetsOf(
  root: string,
  settings: GeneratedPathsSettings,
  files: readonly string[],
): Promise<ReadonlySet<string>> {
  const nx = await readOptionalJSON(path.resolve(root, settings.workspaceConfig));
  const projects = await Promise.all(
    files.map(async (file) => readOptionalJSON(path.resolve(root, file))),
  );
  return new Set([
    ...Object.keys(recordOf(nx['targetDefaults'])),
    ...projects.flatMap((project) => Object.keys(recordOf(project['targets']))),
  ]);
}

export async function repositoryOf(
  root: string,
  settings: GeneratedPathsSettings,
  files: readonly string[],
): Promise<Repository> {
  const texts = await Promise.all(
    settings.ciFiles.map(async (file) => readText(path.resolve(root, file), file)),
  );
  return {
    root,
    settings,
    manifest: await readOptionalJSON(path.resolve(root, settings.manifest)),
    targets: await targetsOf(root, settings, files),
    workflow: texts.map((text) => (text.kind === 'ok' ? text.value : '')).join('\n'),
  };
}

function splitReference(reference: string): readonly [string, string] {
  const colon = reference.indexOf(':');
  return colon === -1 ? [reference, ''] : [reference.slice(0, colon), reference.slice(colon + 1)];
}

async function resolveScript(repository: Repository, reference: string): Promise<boolean> {
  const colon = reference.indexOf(':');
  const manifest = await readOptionalJSON(path.join(repository.root, reference.slice(0, colon)));
  return colon > 0 && Object.hasOwn(recordOf(manifest['scripts']), reference.slice(colon + 1));
}

async function generatorResolves(repository: Repository, reference: string): Promise<boolean> {
  const [form, rest] = splitReference(reference);
  if (form === 'nx') return repository.targets.has(rest);
  if (form === 'script') return resolveScript(repository, rest);
  const probe = new Map(Object.entries(EXTERNAL_TOOLS)).get(rest);
  return form === 'tool' && probe?.(repository.manifest) === true;
}

function checkScriptWords(manifest: JSONRecord): readonly string[] {
  return String(recordOf(manifest['scripts'])['check']).split(/[\s,]+/u);
}

function isRepositoryFile(root: string, relative: string): boolean {
  const target = path.resolve(root, relative);
  if (!existsSync(target)) return false;
  const real = realpathSync(target);
  const [first] = path.relative(realpathSync(root), real).split(path.sep);
  return first !== '..' && statSync(real).isFile();
}

function gateResolves(repository: Repository, reference: string): boolean {
  const [form, rest] = splitReference(reference);
  if (rest === '') return false;
  if (form === 'spec') return isRepositoryFile(repository.root, rest);
  if (form === 'ci') return repository.workflow.includes(rest);
  return (
    form === 'check' &&
    checkScriptWords(repository.manifest).includes(rest) &&
    repository.targets.has(rest)
  );
}

function isKnownForm(reference: string, forms: readonly string[]): boolean {
  return forms.includes(splitReference(reference)[0]);
}

function where({ settings }: Repository, record: GeneratedPattern): string {
  return `${settings.attributesFile}:${String(record.line)}: ${record.pattern}`;
}

function missingAttribute(place: string, name: string, forms: string): string {
  return `${place} has no ${name} attribute; add ${name}=<reference> in one of these forms: ${forms}`;
}

async function referenceFinding(
  repository: Repository,
  record: GeneratedPattern,
  name: string,
): Promise<string | undefined> {
  const isGenerator = name === GENERATOR_ATTRIBUTE;
  const reference = isGenerator ? record.generator : record.gate;
  const forms = isGenerator ? GENERATOR_FORMS : GATE_FORMS;
  if (reference === undefined) return missingAttribute(where(repository, record), name, forms);
  if (!isKnownForm(reference, isGenerator ? ['nx', 'script', 'tool'] : ['spec', 'ci', 'check'])) {
    return `${where(repository, record)}: ${name} ${reference} is not a known form; use one of: ${forms}`;
  }
  const resolves = isGenerator
    ? await generatorResolves(repository, reference)
    : gateResolves(repository, reference);
  return resolves
    ? undefined
    : `${where(repository, record)}: ${name} ${reference} does not resolve`;
}

export async function backingFindings(
  repository: Repository,
  records: readonly GeneratedPattern[],
): Promise<readonly string[]> {
  const found = await Promise.all(
    records.flatMap((record) =>
      record.problem === undefined
        ? [GENERATOR_ATTRIBUTE, GATE_ATTRIBUTE].map(async (name) =>
            referenceFinding(repository, record, name),
          )
        : [Promise.resolve(`${where(repository, record)}: ${record.problem}`)],
    ),
  );
  return found.filter((finding): finding is string => finding !== undefined);
}
