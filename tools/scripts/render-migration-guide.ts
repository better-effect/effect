import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { err, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { MigrationGuideError } from './migration-guide-error.ts';

export interface GuideMappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly target: string;
  readonly outcome: string;
  readonly confidence: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
}

export interface GuideCatalogueRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: 'error' | 'warn';
  readonly presets: readonly string[];
  readonly status: 'built' | 'backlog';
  readonly messages: Readonly<Record<string, { readonly what: string; readonly fix: string }>>;
}

export interface GuideDeviation {
  readonly id: string;
  readonly effectDefault: string;
  readonly ourDefault: string;
  readonly migration: string;
}

export interface GuideInput {
  readonly mapping: readonly GuideMappingEntry[];
  readonly catalogue: readonly GuideCatalogueRow[];
  readonly deviations: readonly GuideDeviation[];
}

export interface GuideOutput {
  readonly markdownBlocks: Record<string, string>;
  readonly llms: string;
}

export interface GuideFiles {
  readonly markdown: string;
  readonly llms: string;
  readonly input: GuideInput;
}

export interface DriftFinding {
  readonly file: 'markdown' | 'llms';
  readonly block: string;
  readonly kind: 'drift' | 'missing-anchor' | 'stale-fix';
  readonly message: string;
}

export const GENERATED_BLOCKS: readonly string[] = ['naming', 'rules', 'deviations', 'retired'];

export const RETIRED_NAMES: readonly string[] = ['runOrThrow', 'fromPromise'];

export const MIGRATE_PRESET = 'migrate-from-effect';

export const GUIDE_FILE = 'docs/migration/effect-to-better-effect.md';

export const LLMS_FILE = 'docs/agent-guide/llms-migration.txt';

export const DEVIATIONS_FILE = 'docs/architecture/arc42/effect-deviations.md';

export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';

const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

const failure = (message: string): Err<MigrationGuideError> =>
  err(new MigrationGuideError({ message }));

export const EXIT_CODES: readonly (readonly [number, string])[] = [
  [0, 'success: migrated, check clean, tests equal'],
  [1, 'check findings: Effect is still present'],
  [2, 'usage or configuration error'],
  [3, 'type errors remain after the repair loop'],
  [4, 'tests differ before and after, or an assertion changed'],
  [5, 'a harness gate was exceeded (only with --gate)'],
  [6, 'not reproducible: dirty tree, no lockfile, or Node does not satisfy engines'],
  [7, 'internal error of the tool'],
];

function cell(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replaceAll(/\s*\n\s*/g, ' ')
    .trim();
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ];
  return lines.join('\n');
}

function byText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function migrationRules(catalogue: readonly GuideCatalogueRow[]): readonly GuideCatalogueRow[] {
  return catalogue
    .filter((row) => row.status === 'built' && row.presets.includes(MIGRATE_PRESET))
    .toSorted((a, b) => byText(a.id, b.id));
}

function joinMessages(
  row: GuideCatalogueRow,
  pick: (message: { readonly what: string; readonly fix: string }) => string,
): string {
  return Object.values(row.messages).map(pick).join('<br>');
}

function referencedDeviations(
  mapping: readonly GuideMappingEntry[],
  known: ReadonlyMap<string, GuideDeviation>,
): Result<ReadonlySet<string>, MigrationGuideError> {
  const referenced = new Set<string>();
  for (const entry of mapping) {
    for (const id of entry.deviations) {
      if (!known.has(id)) {
        return failure(`mapping entry ${entry.key} references unknown deviation ${id}`);
      }
      referenced.add(id);
    }
  }
  return ok(referenced);
}

export function renderGuide(input: GuideInput): Result<GuideOutput, MigrationGuideError> {
  const mapping = input.mapping.toSorted(
    (a, b) => byText(a.module, b.module) || byText(a.member, b.member) || byText(a.key, b.key),
  );
  const known = new Map(input.deviations.map((deviation) => [deviation.id, deviation]));
  const checked = referencedDeviations(mapping, known);
  if (checked.kind !== 'ok') return checked;
  const referenced = checked.value;
  const rules = migrationRules(input.catalogue);
  const naming = table(
    ['Effect', 'better-effect', 'Outcome', 'Confidence', 'Group', 'Deviations'],
    mapping.map((entry) => [
      `\`${entry.key}\``,
      entry.target,
      entry.outcome,
      entry.confidence,
      entry.group,
      entry.deviations.toSorted(byText).join(', '),
    ]),
  );
  const ruleTable = table(
    ['Rule', 'What', 'Fix', 'Severity', 'Presets'],
    rules.map((row) => [
      `\`${row.id}\``,
      joinMessages(row, (m) => m.what),
      joinMessages(row, (m) => m.fix),
      row.severity,
      row.presets.join(', '),
    ]),
  );
  const deviations = table(
    ['Deviation', 'Effect default', 'better-effect default', 'What the migration writes'],
    [...referenced]
      .toSorted(byText)
      .flatMap((id) => {
        const deviation = known.get(id);
        return deviation === undefined ? [] : [deviation];
      })
      .map((d) => [d.id, d.effectDefault, d.ourDefault, d.migration]),
  );
  const retired = [
    'These names no longer exist and have no replacement under the same name:',
    '',
    ...RETIRED_NAMES.map((name) => `- \`${name}\``),
  ].join('\n');
  const llms = [
    '# Migrating from Effect',
    '',
    'Commands:',
    '- `better-effect upgrade`: rewrites a project from Effect to better-effect.',
    '- `better-effect check`: lists what is still left; `better-effect check --fix` applies the fixes it can.',
    '',
    'Exit codes:',
    ...EXIT_CODES.map(([code, meaning]) => `${String(code)} ${meaning}`),
    '',
    `Rules of the ${MIGRATE_PRESET} preset:`,
    ...rules.map((row) => `- ${row.id}`),
    '',
  ].join('\n');
  return ok({
    markdownBlocks: { naming, rules: ruleTable, deviations, retired },
    llms,
  });
}

const missingMarkers = (name: string): Err<MigrationGuideError> =>
  failure(`guide is missing the generated block markers for "${name}"`);

function markerPattern(name: string): RegExp {
  return new RegExp(`<!-- generated:${name} -->\\n([\\s\\S]*?)\\n?<!-- /generated:${name} -->`);
}

export function slugify(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replaceAll(' ', '-');
}

function headingSlugs(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const slugs = new Set<string>();
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const match = fenced ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    const text = match?.[1];
    if (text === undefined) continue;
    const base = slugify(text.replaceAll(/[`*_]/g, (c) => (c === '_' ? '_' : '')));
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${String(count)}`);
  }
  return slugs;
}

export function checkDrift(
  files: GuideFiles,
): Result<readonly DriftFinding[], MigrationGuideError> {
  const rendered = renderGuide(files.input);
  if (rendered.kind !== 'ok') return rendered;
  const fresh = rendered.value;
  const findings: DriftFinding[] = [];
  for (const name of GENERATED_BLOCKS) {
    const match = markerPattern(name).exec(files.markdown);
    if (match === null) return missingMarkers(name);
    if ((match[1] ?? '').trim() !== (fresh.markdownBlocks[name] ?? '').trim()) {
      findings.push({
        file: 'markdown',
        block: name,
        kind: 'drift',
        message: `generated block "${name}" differs from the render; run render-migration-guide --write`,
      });
    }
  }
  if (files.llms.trim() !== fresh.llms.trim()) {
    findings.push({
      file: 'llms',
      block: 'llms',
      kind: 'drift',
      message: 'llms section differs from the render; run render-migration-guide --write',
    });
  }
  const slugs = headingSlugs(files.markdown);
  const anchors = new Set<string>([
    ...files.input.mapping.map((entry) => entry.anchor),
    ...migrationRules(files.input.catalogue).map((row) => `rule-${row.id}`),
  ]);
  for (const anchor of [...anchors].toSorted(byText)) {
    if (!slugs.has(anchor)) {
      findings.push({
        file: 'markdown',
        block: 'anchors',
        kind: 'missing-anchor',
        message: `no heading in the guide has the anchor "${anchor}"`,
      });
    }
  }
  findings.push(...staleRuleFixes(files.markdown, files.input.catalogue));
  return ok(findings);
}

function normalizeFix(text: string): string {
  const trimmed = text.trim().replace(/\.$/, '');
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function staleRuleFixes(
  markdown: string,
  catalogue: readonly GuideCatalogueRow[],
): readonly DriftFinding[] {
  const rows = new Map(catalogue.map((row) => [row.id, row]));
  const findings: DriftFinding[] = [];
  for (const match of markdown.matchAll(/^### rule-(\S+)\n+([^\n]*)/gm)) {
    const id = match[1] ?? '';
    const row = rows.get(id);
    if (row === undefined) continue;
    const fix = /\bFix: (.*)$/.exec(match[2] ?? '')?.[1];
    const known = Object.values(row.messages).map((message) => normalizeFix(message.fix));
    if (fix !== undefined && known.includes(normalizeFix(fix))) continue;
    findings.push({
      file: 'markdown',
      block: `rule-${id}`,
      kind: 'stale-fix',
      message: `section "rule-${id}" has a fix text that is not a catalogue fix of ${id}; copy one from packages/lint/src/catalogue/rows.ts`,
    });
  }
  return findings;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function loadExport(
  root: string,
  source: string,
  name: string,
): Promise<Result<readonly unknown[], MigrationGuideError>> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(root, source)).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  if (!Array.isArray(value)) return failure(`${source} does not export an array "${name}"`);
  return ok(value as readonly unknown[]);
}

function str(row: Readonly<Record<string, unknown>>, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

function strings(row: Readonly<Record<string, unknown>>, key: string): readonly string[] {
  const value = row[key];
  return Array.isArray(value)
    ? (value as readonly unknown[]).filter((v): v is string => typeof v === 'string')
    : [];
}

function toMapping(row: unknown): GuideMappingEntry {
  const r = isRecord(row) ? row : {};
  return {
    key: str(r, 'key'),
    module: str(r, 'module'),
    member: str(r, 'member'),
    target: str(r, 'target'),
    outcome: str(r, 'outcome'),
    confidence: str(r, 'confidence'),
    group: str(r, 'group'),
    anchor: str(r, 'anchor'),
    deviations: strings(r, 'deviations'),
  };
}

function toCatalogue(row: unknown): GuideCatalogueRow {
  const r = isRecord(row) ? row : {};
  const messages: Record<string, { readonly what: string; readonly fix: string }> = {};
  const raw = r['messages'];
  if (isRecord(raw)) {
    for (const [id, message] of Object.entries(raw)) {
      const m = isRecord(message) ? message : {};
      messages[id] = { what: str(m, 'what'), fix: str(m, 'fix') };
    }
  }
  return {
    id: str(r, 'id'),
    kind: str(r, 'kind'),
    severity: r['severity'] === 'warn' ? 'warn' : 'error',
    presets: strings(r, 'presets'),
    status: r['status'] === 'built' ? 'built' : 'backlog',
    messages,
  };
}

function unescapeMarkdown(text: string): string {
  return text.replaceAll(/\\([^A-Za-z0-9\s])/g, '$1');
}

export function parseDeviations(markdown: string): readonly GuideDeviation[] {
  const rows: GuideDeviation[] = [];
  for (const line of markdown.split('\n')) {
    const text = unescapeMarkdown(line.trim());
    if (!/^\|\s*DV-\d+\s*\|/.test(text)) continue;
    const parts = text
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((part) => part.trim());
    const [id, effectDefault, ourDefault] = parts;
    const migration = parts.at(-1);
    if (id === undefined || effectDefault === undefined || ourDefault === undefined) continue;
    rows.push({ id, effectDefault, ourDefault, migration: migration ?? '' });
  }
  return rows;
}

export function writeBlocks(
  markdown: string,
  blocks: Readonly<Record<string, string>>,
): Result<string, MigrationGuideError> {
  let result = markdown;
  for (const name of GENERATED_BLOCKS) {
    const pattern = markerPattern(name);
    if (!pattern.test(result)) return missingMarkers(name);
    const body = blocks[name] ?? '';
    result = result.replace(
      pattern,
      () => `<!-- generated:${name} -->\n${body}\n<!-- /generated:${name} -->`,
    );
  }
  return ok(result);
}

async function loadInput(root: string): Promise<Result<GuideInput, MigrationGuideError>> {
  const mapping = await loadExport(root, MAPPING_SOURCE, 'MAPPING');
  if (mapping.kind !== 'ok') return mapping;
  const catalogue = await loadExport(root, CATALOGUE_SOURCE, 'CATALOGUE');
  if (catalogue.kind !== 'ok') return catalogue;
  const deviations = parseDeviations(readFileSync(path.resolve(root, DEVIATIONS_FILE), 'utf8'));
  return ok({
    mapping: mapping.value.map(toMapping),
    catalogue: catalogue.value.map(toCatalogue),
    deviations,
  });
}

function writeOutput(
  root: string,
  markdown: string,
  out: GuideOutput,
): Result<number, MigrationGuideError> {
  const written = writeBlocks(markdown, out.markdownBlocks);
  if (written.kind !== 'ok') return written;
  const llmsPath = path.resolve(root, LLMS_FILE);
  writeFileSync(path.resolve(root, GUIDE_FILE), written.value);
  mkdirSync(path.dirname(llmsPath), { recursive: true });
  writeFileSync(llmsPath, out.llms);
  console.log(`render-migration-guide: wrote ${GUIDE_FILE} and ${LLMS_FILE}`);
  return ok(EXIT_OK);
}

function checkOutput(
  root: string,
  markdown: string,
  input: GuideInput,
): Result<number, MigrationGuideError> {
  const llmsPath = path.resolve(root, LLMS_FILE);
  const llms = existsSync(llmsPath) ? readFileSync(llmsPath, 'utf8') : '';
  const findings = checkDrift({ markdown, llms, input });
  if (findings.kind !== 'ok') return findings;
  for (const finding of findings.value) {
    console.error(`${finding.file}/${finding.block}: ${finding.message}`);
  }
  console.log(`render-migration-guide: ${String(findings.value.length)} findings`);
  return ok(findings.value.length > 0 ? EXIT_FAILED : EXIT_OK);
}

async function execute(write: boolean): Promise<Result<number, MigrationGuideError>> {
  const root = process.cwd();
  const input = await loadInput(root);
  if (input.kind !== 'ok') return input;
  const guidePath = path.resolve(root, GUIDE_FILE);
  if (!existsSync(guidePath)) {
    return failure(`${GUIDE_FILE} does not exist: the generated block markers are missing`);
  }
  const markdown = readFileSync(guidePath, 'utf8');
  if (!write) return checkOutput(root, markdown, input.value);
  const out = renderGuide(input.value);
  return out.kind === 'ok' ? writeOutput(root, markdown, out.value) : out;
}

const program = (write: boolean): Op<number, MigrationGuideError> =>
  op<{ errors: MigrationGuideError }>('render-migration-guide')(async (ctx) => {
    const result = await execute(write);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Result<number, MigrationGuideError>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function runCli(args: readonly string[]): Promise<number> {
  const check = args.includes('--check');
  const write = args.includes('--write');
  if (check === write || args.some((a) => a !== '--check' && a !== '--write')) {
    console.error('usage: render-migration-guide.ts (--check | --write)');
    return EXIT_USAGE;
  }
  const outcome = await run(program(write));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await runCli(argv.slice(2));
}
