import { existsSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import { takeOption } from '@better-effect/tools-io/options';
import {
  MISSING_CODE,
  parseJson,
  readJsonFile,
  readText,
  readTextSync,
} from '@better-effect/tools-io/script-io';
import {
  GATE_ATTRIBUTE,
  GENERATOR_ATTRIBUTE,
  parseGeneratedPatterns,
  renderIgnoreBlock,
} from './generated-paths-attributes.ts';
import type { GeneratedPattern } from './generated-paths-attributes.ts';
import { blockFindings, IGNORE_KEY, unbackedFindings } from './ignore-findings.ts';
import { argumentsOf, settingsOf } from './settings.ts';
import type { GeneratedPathsSettings } from './settings.ts';

export { IGNORE_KEY } from './ignore-findings.ts';
export type { GeneratedPathsSettings } from './settings.ts';
export const GENERATOR_FORMS =
  'nx:<target>, script:<path of package.json>:<script>, tool:pnpm, tool:rstest, tool:nx';
export const GATE_FORMS =
  'spec:<path>, ci:<fragment of ci.yml or its setup action>, check:<target>';
export const EXIT_CLEAN = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_INPUT = 2;
export const WRITE_FLAG = '--write';
export const CONFIG_FLAG = '--config';
export const USAGE = 'usage: generated-paths --config <file> [--write]';
const BAD_SETTINGS = 'invalid generated-paths settings';
export type SettingsRead = OpResult<GeneratedPathsSettings, string>;

type JSONRecord = Readonly<Record<string, unknown>>;

export const EXTERNAL_TOOLS: Readonly<Record<string, (manifest: JSONRecord) => boolean>> =
  Object.freeze({
    pnpm: (manifest) => String(manifest['packageManager']).startsWith('pnpm@'),
    rstest: (manifest) => '@rstest/core' in recordOf(manifest['devDependencies']),
    nx: (manifest) => 'nx' in recordOf(manifest['devDependencies']),
  });

export type Inspection =
  | { readonly kind: 'input'; readonly message: string }
  | { readonly kind: 'findings'; readonly findings: readonly string[] };

interface Repository {
  readonly settings: GeneratedPathsSettings;
  readonly root: string;
  readonly manifest: JSONRecord;
  readonly targets: ReadonlySet<string>;
  readonly workflow: string;
}

function recordOf(value: unknown): JSONRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

async function readJSON(root: string, file: string): Promise<OpResult<unknown, string>> {
  const text = await readText(path.resolve(root, file), file);
  if (text.kind !== 'ok') return err(`${file} cannot be read`);
  const parsed = await parseJson(text.value, file);
  return parsed.kind === 'ok' ? ok(parsed.value) : err(`${file} is not valid JSON; fix it by hand`);
}

export async function readSettings(root: string, file: string): Promise<SettingsRead> {
  const loaded = await readJSON(root, file);
  if (loaded.kind !== 'ok') return loaded;
  const settings = settingsOf(loaded.value);
  return settings === undefined ? err(`${file} is not a generated-paths config`) : ok(settings);
}

async function readOptionalJSON(file: string): Promise<JSONRecord> {
  const loaded = await readJsonFile(file, file);
  return loaded.kind === 'ok' ? recordOf(loaded.value) : {};
}

function childProjects(root: string, folder: string): readonly string[] | undefined {
  const parent = path.resolve(root, folder);
  const listed = settleSync(() => readdirSync(parent, { withFileTypes: true }));
  if (listed.kind === 'defect') return errorCode(listed.defect) === MISSING_CODE ? [] : undefined;
  return listed.value
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(parent, entry.name, 'project.json'));
}

function projectFiles(
  root: string,
  settings: GeneratedPathsSettings,
): OpResult<readonly string[], string> {
  const files = [...settings.projects];
  for (const folder of settings.projectFolders) {
    const nested = childProjects(root, folder);
    if (nested === undefined) return err(`${folder} cannot be read`);
    files.push(...nested);
  }
  return ok(files);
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

async function repositoryOf(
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
  return colon > 0 && reference.slice(colon + 1) in recordOf(manifest['scripts']);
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

async function backingFindings(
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

interface IgnoreList {
  readonly file: string;
  readonly values: readonly string[];
}

async function configEntries(
  root: string,
  settings: GeneratedPathsSettings,
): Promise<OpResult<readonly IgnoreList[], string>> {
  const entries: IgnoreList[] = [];
  for (const { file, key } of settings.toolConfigs) {
    const loaded = await readJSON(root, file);
    if (loaded.kind !== 'ok') return loaded;
    entries.push({ file, values: stringsOf(recordOf(loaded.value)[key]) });
  }
  return ok(entries);
}

export async function inspectGeneratedPaths(
  root: string,
  input: GeneratedPathsSettings,
): Promise<Inspection> {
  const settings = settingsOf(input);
  if (!settings) return { kind: 'input', message: BAD_SETTINGS };
  const { attributesFile, formatterConfig } = settings;
  const attributes = await readText(path.resolve(root, attributesFile), attributesFile);
  if (attributes.kind !== 'ok') {
    return { kind: 'input', message: `${attributesFile} cannot be read` };
  }
  const oxfmt = await readJSON(root, formatterConfig);
  if (oxfmt.kind !== 'ok') return { kind: 'input', message: oxfmt.error };
  const configs = await configEntries(root, settings);
  if (configs.kind !== 'ok') return { kind: 'input', message: configs.error };
  const files = projectFiles(root, settings);
  if (files.kind !== 'ok') return { kind: 'input', message: files.error };
  const records = parseGeneratedPatterns(attributes.value);
  const expected = renderIgnoreBlock(records);
  const known = new Set(expected);
  const list = stringsOf(recordOf(oxfmt.value)[IGNORE_KEY]);
  const block = blockFindings(settings, expected, list);
  const handWritten = block.length === 0 ? list.slice(expected.length) : [];
  const entries = [...configs.value, { file: formatterConfig, values: handWritten }];
  return {
    kind: 'findings',
    findings: [
      ...(await backingFindings(await repositoryOf(root, settings, files.value), records)),
      ...block,
      ...entries.flatMap(({ file, values }) => unbackedFindings(settings, file, values, known)),
    ],
  };
}

export async function checkGeneratedPaths(
  root: string,
  input: GeneratedPathsSettings,
): Promise<readonly string[]> {
  const inspection = await inspectGeneratedPaths(root, input);
  return inspection.kind === 'input' ? [inspection.message] : inspection.findings;
}

function changed(file: string, label: string, previous: string): string | undefined {
  const now = readTextSync(file, label);
  if (now.kind !== 'ok') return `${label} cannot be read`;
  return now.value === previous ? undefined : `${label} changed during write`;
}

export async function writeOxfmtBlock(
  root: string,
  input: GeneratedPathsSettings,
): Promise<string | undefined> {
  const settings = settingsOf(input);
  if (!settings) return BAD_SETTINGS;
  const { attributesFile, formatterConfig } = settings;
  const source = path.resolve(root, attributesFile);
  const target = path.resolve(root, formatterConfig);
  const attributes = readTextSync(source, attributesFile);
  if (attributes.kind !== 'ok') return `${attributesFile} cannot be read`;
  const before = readTextSync(target, formatterConfig);
  if (before.kind !== 'ok') return `${formatterConfig} cannot be read`;
  const parsed = await parseJson(before.value, formatterConfig);
  if (parsed.kind !== 'ok') return `${formatterConfig} is not valid JSON; fix it by hand`;
  const config = recordOf(parsed.value);
  const expected = renderIgnoreBlock(parseGeneratedPatterns(attributes.value));
  const kept = stringsOf(config[IGNORE_KEY]).filter((entry) => !expected.includes(entry));
  const next = { ...config, [IGNORE_KEY]: [...expected, ...kept] };
  const problem =
    changed(source, attributesFile, attributes.value) ??
    changed(target, formatterConfig, before.value);
  if (problem !== undefined) return problem;
  const written = settleSync(() => {
    writeFileSync(target, `${JSON.stringify(next, null, 2)}\n`);
  });
  return written.kind === 'ok' ? undefined : `${formatterConfig} cannot be written`;
}

async function runWrite(cwd: string, settings: GeneratedPathsSettings): Promise<number> {
  const problem = await writeOxfmtBlock(cwd, settings);
  if (problem !== undefined) {
    console.error(problem);
    return EXIT_INPUT;
  }
  console.log(`generated-paths: wrote the generated block of ${settings.formatterConfig}`);
  return EXIT_CLEAN;
}

async function runCheck(cwd: string, settings: GeneratedPathsSettings): Promise<number> {
  const inspection = await inspectGeneratedPaths(cwd, settings);
  if (inspection.kind === 'input') {
    console.error(inspection.message);
    return EXIT_INPUT;
  }
  if (inspection.findings.length === 0) {
    console.log('generated-paths: every generated pattern has a generator and a gate');
    return EXIT_CLEAN;
  }
  console.error(inspection.findings.join('\n'));
  return EXIT_FINDINGS;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const words = argumentsOf(args);
  const { value: file, rest } = takeOption(words ?? [], CONFIG_FLAG);
  const known = rest.length === 0 || (rest.length === 1 && rest[0] === WRITE_FLAG);
  if (file === undefined || file.startsWith('--') || !known) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  const settings = await readSettings(cwd, file);
  if (settings.kind !== 'ok') {
    console.error(settings.error);
    return EXIT_INPUT;
  }
  return rest.length === 1 ? runWrite(cwd, settings.value) : runCheck(cwd, settings.value);
}
