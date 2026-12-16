import { existsSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseJson, readText } from '@better-effect/tools-io/script-io';
import {
  GATE_ATTRIBUTE,
  GENERATOR_ATTRIBUTE,
  parseGeneratedPatterns,
  renderIgnoreBlock,
} from './generated-paths-attributes.ts';
import type { GeneratedPattern } from './generated-paths-attributes.ts';

export const OXFMT_CONFIG = '.oxfmtrc.json';
export const ATTRIBUTES_FILE = '.gitattributes';
export const JSCPD_CONFIG = '.jscpd.json';
export const OXLINT_CONFIG = '.oxlintrc.json';
export const IGNORE_KEY = 'ignorePatterns';
export const GENERATOR_FORMS =
  'nx:<target>, script:<path of package.json>:<script>, tool:pnpm, tool:rstest, tool:nx';
export const GATE_FORMS =
  'spec:<path>, ci:<fragment of ci.yml or its setup action>, check:<target>';
export const CI_FILES: readonly string[] = [
  '.github/workflows/ci.yml',
  '.github/actions/setup/action.yml',
];
export const EXIT_CLEAN = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_INPUT = 2;
export const WRITE_FLAG = '--write';
export const USAGE = 'usage: node tools/scripts/generated-paths.ts [--write]';
export const WRITE_COMMAND = `node tools/scripts/generated-paths.ts ${WRITE_FLAG}`;

export interface PendingBacking {
  readonly file: string;
  readonly entry: string;
  readonly issue: number;
}

export const PENDING_BACKING: readonly PendingBacking[] = Object.freeze([
  { file: '.jscpd.json', entry: '**/*.generated.ts', issue: 2025 },
]);

interface ToolConfig {
  readonly file: string;
  readonly key: string;
}

export const TOOL_CONFIGS: readonly ToolConfig[] = Object.freeze([
  { file: JSCPD_CONFIG, key: 'ignore' },
  { file: OXLINT_CONFIG, key: IGNORE_KEY },
]);

type JsonRecord = Readonly<Record<string, unknown>>;

export const EXTERNAL_TOOLS: Readonly<Record<string, (manifest: JsonRecord) => boolean>> =
  Object.freeze({
    pnpm: (manifest) => String(manifest['packageManager']).startsWith('pnpm@'),
    rstest: (manifest) => '@rstest/core' in recordOf(manifest['devDependencies']),
    nx: (manifest) => 'nx' in recordOf(manifest['devDependencies']),
  });

export type Inspection =
  | { readonly kind: 'input'; readonly message: string }
  | { readonly kind: 'findings'; readonly findings: readonly string[] };

type Loaded =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string };

interface Repository {
  readonly root: string;
  readonly manifest: JsonRecord;
  readonly targets: ReadonlySet<string>;
  readonly workflow: string;
}

function recordOf(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

async function readJson(root: string, file: string): Promise<Loaded> {
  const text = await readText(path.join(root, file), file);
  if (text.kind !== 'ok') return { ok: false, message: `${file} cannot be read` };
  const parsed = await parseJson(text.value, file);
  return parsed.kind === 'ok'
    ? { ok: true, value: parsed.value }
    : { ok: false, message: `${file} is not valid JSON; fix it by hand` };
}

async function readOptionalJson(root: string, file: string): Promise<JsonRecord> {
  const loaded = await readJson(root, file);
  return loaded.ok ? recordOf(loaded.value) : {};
}

function projectFiles(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  const names = existsSync(packages)
    ? readdirSync(packages, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join('packages', entry.name, 'project.json'))
    : [];
  return ['tools/project.json', ...names];
}

async function targetsOf(root: string): Promise<ReadonlySet<string>> {
  const nx = await readOptionalJson(root, 'nx.json');
  const projects = await Promise.all(
    projectFiles(root).map(async (file) => readOptionalJson(root, file)),
  );
  return new Set([
    ...Object.keys(recordOf(nx['targetDefaults'])),
    ...projects.flatMap((project) => Object.keys(recordOf(project['targets']))),
  ]);
}

async function repositoryOf(root: string): Promise<Repository> {
  const texts = await Promise.all(
    CI_FILES.map(async (file) => readText(path.join(root, file), file)),
  );
  return {
    root,
    manifest: await readOptionalJson(root, 'package.json'),
    targets: await targetsOf(root),
    workflow: texts.map((text) => (text.kind === 'ok' ? text.value : '')).join('\n'),
  };
}

function splitReference(reference: string): readonly [string, string] {
  const colon = reference.indexOf(':');
  return colon === -1 ? [reference, ''] : [reference.slice(0, colon), reference.slice(colon + 1)];
}

async function resolveScript(repository: Repository, reference: string): Promise<boolean> {
  const colon = reference.indexOf(':');
  const manifest = await readOptionalJson(repository.root, reference.slice(0, colon));
  return colon > 0 && reference.slice(colon + 1) in recordOf(manifest['scripts']);
}

async function generatorResolves(repository: Repository, reference: string): Promise<boolean> {
  const [form, rest] = splitReference(reference);
  if (form === 'nx') return repository.targets.has(rest);
  if (form === 'script') return resolveScript(repository, rest);
  const probe = new Map(Object.entries(EXTERNAL_TOOLS)).get(rest);
  return form === 'tool' && probe?.(repository.manifest) === true;
}

function checkScriptWords(manifest: JsonRecord): readonly string[] {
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

function where(record: GeneratedPattern): string {
  return `${ATTRIBUTES_FILE}:${String(record.line)}: ${record.pattern}`;
}

function missingAttribute(record: GeneratedPattern, name: string, forms: string): string {
  return `${where(record)} has no ${name} attribute; add ${name}=<reference> in one of these forms: ${forms}`;
}

async function referenceFinding(
  repository: Repository,
  record: GeneratedPattern,
  name: string,
): Promise<string | undefined> {
  const isGenerator = name === GENERATOR_ATTRIBUTE;
  const reference = isGenerator ? record.generator : record.gate;
  const forms = isGenerator ? GENERATOR_FORMS : GATE_FORMS;
  if (reference === undefined) return missingAttribute(record, name, forms);
  if (!isKnownForm(reference, isGenerator ? ['nx', 'script', 'tool'] : ['spec', 'ci', 'check'])) {
    return `${where(record)}: ${name} ${reference} is not a known form; use one of: ${forms}`;
  }
  const resolves = isGenerator
    ? await generatorResolves(repository, reference)
    : gateResolves(repository, reference);
  return resolves ? undefined : `${where(record)}: ${name} ${reference} does not resolve`;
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
        : [Promise.resolve(`${where(record)}: ${record.problem}`)],
    ),
  );
  return found.filter((finding): finding is string => finding !== undefined);
}

function blockFindings(expected: readonly string[], list: readonly string[]): readonly string[] {
  const missing = expected.filter((entry) => !list.includes(entry));
  if (missing.length > 0) {
    return [
      `${OXFMT_CONFIG}: ${IGNORE_KEY} lacks generated patterns; add ${missing.join(', ')} (run ${WRITE_COMMAND})`,
    ];
  }
  const fresh = expected.every((entry, index) => list[index] === entry);
  return fresh
    ? list
        .slice(expected.length)
        .filter((entry) => expected.includes(entry))
        .map(
          (entry) =>
            `${OXFMT_CONFIG}: ${entry} is a generated pattern written a second time, a second list; remove it from the hand-written entries`,
        )
    : [
        `${OXFMT_CONFIG}: the generated patterns must come first in .gitattributes order; reorder ${IGNORE_KEY} (run ${WRITE_COMMAND})`,
      ];
}

function unbackedFindings(
  file: string,
  entries: readonly string[],
  known: ReadonlySet<string>,
): readonly string[] {
  const pending = PENDING_BACKING.filter((row) => row.file === file).map((row) => row.entry);
  return entries
    .filter((entry) => entry.includes('generated') && !known.has(entry) && !pending.includes(entry))
    .map(
      (entry) =>
        `${file}: ${entry} looks like a generated path that .gitattributes does not list; add a line with ${GENERATOR_ATTRIBUTE} and ${GATE_ATTRIBUTE}`,
    );
}

function pendingFindings(
  entriesByFile: ReadonlyMap<string, readonly string[]>,
  known: ReadonlySet<string>,
): readonly string[] {
  return PENDING_BACKING.flatMap((row) => {
    const tail = `${row.entry} in ${row.file} (issue #${String(row.issue)})`;
    if (!(entriesByFile.get(row.file) ?? []).includes(row.entry)) {
      return [`pending backing row for ${tail} is stale: the entry is gone, remove the row`];
    }
    return known.has(row.entry)
      ? [`pending backing row for ${tail} is backed by .gitattributes now, remove the row`]
      : [];
  });
}

async function configEntries(
  root: string,
): Promise<{ readonly map: ReadonlyMap<string, readonly string[]>; readonly problem?: string }> {
  const map = new Map<string, readonly string[]>();
  for (const { file, key } of TOOL_CONFIGS) {
    const loaded = await readJson(root, file);
    if (!loaded.ok) return { map, problem: loaded.message };
    map.set(file, stringsOf(recordOf(loaded.value)[key]));
  }
  return { map };
}

export async function inspectGeneratedPaths(root: string): Promise<Inspection> {
  const attributes = await readText(path.join(root, ATTRIBUTES_FILE), ATTRIBUTES_FILE);
  const oxfmt = await readJson(root, OXFMT_CONFIG);
  const configs = await configEntries(root);
  if (attributes.kind !== 'ok')
    return { kind: 'input', message: `${ATTRIBUTES_FILE} cannot be read` };
  if (!oxfmt.ok) return { kind: 'input', message: oxfmt.message };
  if (configs.problem !== undefined) return { kind: 'input', message: configs.problem };
  const records = parseGeneratedPatterns(attributes.value);
  const expected = renderIgnoreBlock(records);
  const known = new Set(expected);
  const list = stringsOf(recordOf(oxfmt.value)[IGNORE_KEY]);
  const block = blockFindings(expected, list);
  const handWritten = block.length === 0 ? list.slice(expected.length) : [];
  const entries = new Map([...configs.map, [OXFMT_CONFIG, handWritten]]);
  return {
    kind: 'findings',
    findings: [
      ...(await backingFindings(await repositoryOf(root), records)),
      ...block,
      ...[...entries].flatMap(([file, values]) => unbackedFindings(file, values, known)),
      ...pendingFindings(configs.map, known),
    ],
  };
}

export async function checkGeneratedPaths(root: string): Promise<readonly string[]> {
  const inspection = await inspectGeneratedPaths(root);
  return inspection.kind === 'input' ? [inspection.message] : inspection.findings;
}

export async function writeOxfmtBlock(root: string): Promise<string | undefined> {
  const attributes = await readText(path.join(root, ATTRIBUTES_FILE), ATTRIBUTES_FILE);
  const oxfmt = await readJson(root, OXFMT_CONFIG);
  if (attributes.kind !== 'ok') return `${ATTRIBUTES_FILE} cannot be read`;
  if (!oxfmt.ok) return oxfmt.message;
  const config = recordOf(oxfmt.value);
  const expected = renderIgnoreBlock(parseGeneratedPatterns(attributes.value));
  const kept = stringsOf(config[IGNORE_KEY]).filter((entry) => !expected.includes(entry));
  const next = { ...config, [IGNORE_KEY]: [...expected, ...kept] };
  writeFileSync(path.join(root, OXFMT_CONFIG), `${JSON.stringify(next, null, 2)}\n`);
  return undefined;
}

async function runWrite(cwd: string): Promise<number> {
  const problem = await writeOxfmtBlock(cwd);
  if (problem !== undefined) {
    console.error(problem);
    return EXIT_INPUT;
  }
  console.log(`generated-paths: wrote the generated block of ${OXFMT_CONFIG}`);
  return EXIT_CLEAN;
}

async function runCheck(cwd: string): Promise<number> {
  const inspection = await inspectGeneratedPaths(cwd);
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
  const [flag, ...extra] = args;
  if (extra.length > 0 || (flag !== undefined && flag !== WRITE_FLAG)) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  return flag === WRITE_FLAG ? runWrite(cwd) : runCheck(cwd);
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
