import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import { takeOption } from '@better-effect/tools-io/options';
import { MISSING_CODE, parseJson, readText, readTextSync } from '@better-effect/tools-io/script-io';
import {
  GATE_ATTRIBUTE,
  GENERATOR_ATTRIBUTE,
  parseGeneratedPatterns,
  renderIgnoreBlock,
} from './generated-paths-attributes.ts';
import { backingFindings, recordOf, repositoryOf } from './references.ts';
import { argumentsOf, settingsOf } from './settings.ts';
import type { GeneratedPathsSettings } from './settings.ts';

export { EXTERNAL_TOOLS, GATE_FORMS, GENERATOR_FORMS } from './references.ts';
export type { GeneratedPathsSettings } from './settings.ts';

export const IGNORE_KEY = 'ignorePatterns';
export const EXIT_CLEAN = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_INPUT = 2;
export const WRITE_FLAG = '--write';
export const CONFIG_FLAG = '--config';
export const USAGE = 'usage: generated-paths --config <file> [--write]';
const BAD_SETTINGS = 'invalid generated-paths settings';

export type SettingsRead = OpResult<GeneratedPathsSettings, string>;

export type Inspection =
  | { readonly kind: 'input'; readonly message: string }
  | { readonly kind: 'findings'; readonly findings: readonly string[] };

interface IgnoreList {
  readonly file: string;
  readonly values: readonly string[];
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

function childProjects(root: string, folder: string): readonly string[] | undefined {
  const parent = path.resolve(root, folder);
  const listed = settleSync(() => readdirSync(parent, { withFileTypes: true }));
  if (listed.kind === 'defect') {
    return errorCode(listed.defect) === MISSING_CODE ? [] : undefined;
  }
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

function blockFindings(
  settings: GeneratedPathsSettings,
  expected: readonly string[],
  list: readonly string[],
): readonly string[] {
  const { attributesFile, formatterConfig, writeCommand } = settings;
  const missing = expected.filter((entry) => !list.includes(entry));
  if (missing.length > 0) {
    return [
      `${formatterConfig}: ${IGNORE_KEY} lacks generated patterns; add ${missing.join(', ')} (run ${writeCommand})`,
    ];
  }
  const fresh = expected.every((entry, index) => list[index] === entry);
  return fresh
    ? list
        .slice(expected.length)
        .filter((entry) => expected.includes(entry))
        .map(
          (entry) =>
            `${formatterConfig}: ${entry} is a generated pattern written a second time, a second list; remove it from the hand-written entries`,
        )
    : [
        `${formatterConfig}: the generated patterns must come first in ${attributesFile} order; reorder ${IGNORE_KEY} (run ${writeCommand})`,
      ];
}

function unbackedFindings(
  settings: GeneratedPathsSettings,
  file: string,
  entries: readonly string[],
  known: ReadonlySet<string>,
): readonly string[] {
  return entries
    .filter((entry) => entry.includes('generated') && !known.has(entry))
    .map(
      (entry) =>
        `${file}: ${entry} looks like a generated path that ${settings.attributesFile} does not list; add a line with ${GENERATOR_ATTRIBUTE} and ${GATE_ATTRIBUTE}`,
    );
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
  if (settings === undefined) return { kind: 'input', message: BAD_SETTINGS };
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
  const repository = await repositoryOf(root, settings, files.value);
  return {
    kind: 'findings',
    findings: [
      ...(await backingFindings(repository, records)),
      ...block,
      ...entries.flatMap(({ file, values }) => unbackedFindings(settings, file, values, known)),
    ],
  };
}

export async function checkGeneratedPaths(
  root: string,
  settings: GeneratedPathsSettings,
): Promise<readonly string[]> {
  const inspection = await inspectGeneratedPaths(root, settings);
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
  if (settings === undefined) return BAD_SETTINGS;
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

function oneLine(message: string): string {
  return message.replaceAll('\r', '\\r').replaceAll('\n', '\\n');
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
    console.error(oneLine(settings.error));
    return EXIT_INPUT;
  }
  return rest.length === 1 ? runWrite(cwd, settings.value) : runCheck(cwd, settings.value);
}
