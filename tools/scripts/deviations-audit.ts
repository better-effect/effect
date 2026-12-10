import { lintRuleNames, registeredRuleNames } from './deviations-lint-rules.ts';

export const DEVIATIONS_DIRECTORY = 'docs/architecture/arc42';
export const DEVIATIONS_FILE_PATTERN: RegExp = /^effect-deviations(?:-part\d+)?\.md$/u;
export const DEVIATION_ROW_ID: RegExp = /^DV-\d+$/u;
export const REASON_HEADERS: readonly string[] = ['reason', 'why'];
export const ENFORCED_BY_HEADER = 'enforced by';
export const PLACEHOLDER_CELLS: readonly string[] = ['', '-', '—', '–', '?', 'tbd', 'todo', 'n/a'];
export const LINT_RULE_MODULE_DIRECTORY = 'packages/lint/src/rules';
export const LINT_RULE_SPEC_DIRECTORY = 'packages/lint/test/rules';
export const LINT_RULE_REGISTRY_FILE = 'packages/lint/src/rules/index.ts';

export type DeviationProblem =
  | 'missing-reason'
  | 'missing-enforced-by'
  | 'malformed-row'
  | 'missing-column'
  | 'no-rows';

export interface DeviationFinding {
  readonly file: string;
  readonly line: number;
  readonly row: string;
  readonly problem: DeviationProblem;
  readonly message: string;
}

export interface PlannedRow {
  readonly file: string;
  readonly line: number;
  readonly row: string;
  readonly rule: string;
  readonly message: string;
}

export type RuleRuns = (rule: string) => boolean;

export interface TextAudit {
  readonly rows: number;
  readonly findings: readonly DeviationFinding[];
}

export interface AuditReport extends TextAudit {
  readonly planned: readonly PlannedRow[];
}

export interface DeviationsReader {
  readonly listFiles: (directory: string) => readonly string[];
  readonly readFile: (file: string) => string;
  readonly exists: (file: string) => boolean;
}

interface TableBlock {
  readonly start: number;
  readonly lines: readonly string[];
}

interface DeviationLine {
  readonly line: number;
  readonly cells: readonly string[];
}

interface DeviationTable {
  readonly start: number;
  readonly header: readonly string[];
  readonly rows: readonly DeviationLine[];
}

interface DeviationSource {
  readonly file: string;
  readonly text: string;
}

const PIPE = '|';
const BACKTICK = '`';
const FIX_IN_DRIVE = '(fix it in the Drive doc, then sync)';
const HEADER_AND_DELIMITER_LINES = 2;

function unwrapRow(line: string): string {
  const start = line.startsWith(PIPE) ? 1 : 0;
  const end = line.endsWith(PIPE) && !line.endsWith(`\\${PIPE}`) ? line.length - 1 : line.length;
  return line.slice(start, Math.max(start, end));
}

function backtickRunLength(body: string, index: number): number {
  let length = 0;
  while (body.charAt(index + length) === BACKTICK) length += 1;
  return length;
}

interface Step {
  readonly text: string;
  readonly next: number;
}

function closerOf(body: string, from: number, run: number): number {
  let index = from;
  while (index < body.length) {
    if (body.charAt(index) !== BACKTICK) {
      index += 1;
    } else {
      const length = backtickRunLength(body, index);
      if (length === run) return index;
      index += length;
    }
  }
  return -1;
}

function spanAt(body: string, index: number): Step {
  const run = backtickRunLength(body, index);
  const closer = closerOf(body, index + run, run);
  if (closer === -1) return { text: BACKTICK.repeat(run), next: index + run };
  const next = closer + run;
  return { text: body.slice(index, next).replaceAll(`\\${PIPE}`, PIPE), next };
}

function backslashRunLength(body: string, index: number): number {
  let length = 0;
  while (body.charAt(index + length) === '\\') length += 1;
  return length;
}

function escapedStepAt(body: string, index: number): Step {
  const run = backslashRunLength(body, index);
  if (body.charAt(index + run) === BACKTICK) {
    const slashes = '\\'.repeat(run);
    return run % 2 === 0
      ? { text: slashes, next: index + run }
      : { text: `${slashes}${BACKTICK}`, next: index + run + 1 };
  }
  return body.charAt(index + 1) === PIPE
    ? { text: PIPE, next: index + 2 }
    : { text: '\\', next: index + 1 };
}

function stepAt(body: string, index: number): Step {
  const char = body.charAt(index);
  if (char === '\\') return escapedStepAt(body, index);
  return char === BACKTICK ? spanAt(body, index) : { text: char, next: index + 1 };
}

export function splitRow(line: string): readonly string[] {
  const body = unwrapRow(line.trim());
  const cells: string[] = [];
  let current = '';
  let index = 0;
  while (index < body.length) {
    if (body.charAt(index) === PIPE) {
      cells.push(current);
      current = '';
      index += 1;
    } else {
      const step = stepAt(body, index);
      current += step.text;
      index = step.next;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function tableBlocks(lines: readonly string[]): readonly TableBlock[] {
  const blocks: { start: number; lines: string[] }[] = [];
  let open: { start: number; lines: string[] } | undefined;
  for (const [index, line] of lines.entries()) {
    if (!line.startsWith(PIPE)) {
      open = undefined;
    } else if (open === undefined) {
      open = { start: index, lines: [line] };
      blocks.push(open);
    } else {
      open.lines.push(line);
    }
  }
  return blocks;
}

function normalised(cell: string): string {
  return cell
    .trim()
    .replaceAll(/^[*_]+|[*_]+$/gu, '')
    .toLowerCase();
}

function isPlaceholder(cell: string): boolean {
  return PLACEHOLDER_CELLS.includes(normalised(cell));
}

function finding(
  file: string,
  line: number,
  row: string,
  problem: DeviationProblem,
  message: string,
): DeviationFinding {
  return { file, line, row, problem, message };
}

function missingColumns(
  file: string,
  line: number,
  header: readonly string[],
): readonly DeviationFinding[] {
  const names = header.map(normalised);
  const found: DeviationFinding[] = [];
  if (!names.some((name) => REASON_HEADERS.includes(name))) {
    found.push(
      finding(
        file,
        line,
        '',
        'missing-column',
        `deviation table has no Reason or Why column: add it ${FIX_IN_DRIVE}`,
      ),
    );
  }
  if (!names.includes(ENFORCED_BY_HEADER)) {
    found.push(
      finding(
        file,
        line,
        '',
        'missing-column',
        `deviation table has no Enforced by column: add it ${FIX_IN_DRIVE}`,
      ),
    );
  }
  return found;
}

function rowFindings(
  file: string,
  header: readonly string[],
  row: DeviationLine,
): readonly DeviationFinding[] {
  const names = header.map(normalised);
  const id = row.cells[0] ?? '';
  if (row.cells.length !== header.length) {
    return [
      finding(
        file,
        row.line,
        id,
        'malformed-row',
        `${id} has ${String(row.cells.length)} cells but its table header has ${String(header.length)}: write a pipe inside a cell as \\| or inside a code span ${FIX_IN_DRIVE}`,
      ),
    ];
  }
  const reason = row.cells[names.findIndex((name) => REASON_HEADERS.includes(name))] ?? '';
  const enforcedBy = row.cells[names.indexOf(ENFORCED_BY_HEADER)] ?? '';
  const found: DeviationFinding[] = [];
  if (isPlaceholder(reason)) {
    found.push(
      finding(
        file,
        row.line,
        id,
        'missing-reason',
        `${id} has no reason: write the goal that won over parity in the Reason cell ${FIX_IN_DRIVE}`,
      ),
    );
  }
  if (isPlaceholder(enforcedBy)) {
    found.push(
      finding(
        file,
        row.line,
        id,
        'missing-enforced-by',
        `${id} has no enforced-by: name the type check, build or CI check, lint rule or runtime code in the Enforced by cell ${FIX_IN_DRIVE}`,
      ),
    );
  }
  return found;
}

function deviationTable(block: TableBlock): DeviationTable {
  const rows = block.lines
    .slice(HEADER_AND_DELIMITER_LINES)
    .map((text, offset) => ({
      line: block.start + HEADER_AND_DELIMITER_LINES + offset + 1,
      cells: splitRow(text),
    }))
    .filter((row) => DEVIATION_ROW_ID.test(row.cells[0] ?? ''));
  return { start: block.start, header: splitRow(block.lines[0] ?? ''), rows };
}

function deviationTables(text: string): readonly DeviationTable[] {
  return tableBlocks(text.split('\n')).map((block) => deviationTable(block));
}

function auditTable(table: DeviationTable, file: string): TextAudit {
  const { start, header, rows } = table;
  if (rows.length === 0) return { rows: 0, findings: [] };
  const missing = missingColumns(file, start + 1, header);
  if (missing.length > 0) return { rows: rows.length, findings: missing };
  return {
    rows: rows.length,
    findings: rows.flatMap((row) => rowFindings(file, header, row)),
  };
}

function plannedRow(file: string, row: DeviationLine, rule: string): PlannedRow {
  const id = row.cells[0] ?? '';
  return {
    file,
    line: row.line,
    row: id,
    rule,
    message: `${id} enforcement planned: lint rule \`${rule}\` is not a registered rule with a module and a spec in packages/lint yet, so the row does not count as enforced (BP-02)`,
  };
}

function plannedInTable(
  table: DeviationTable,
  file: string,
  runs: RuleRuns,
): readonly PlannedRow[] {
  const column = table.header.map(normalised).indexOf(ENFORCED_BY_HEADER);
  if (column < 0) return [];
  return table.rows
    .filter((row) => row.cells.length === table.header.length)
    .flatMap((row) =>
      lintRuleNames(row.cells[column] ?? '')
        .filter((rule) => !runs(rule))
        .map((rule) => plannedRow(file, row, rule)),
    );
}

export function plannedRows(text: string, file: string, runs: RuleRuns): readonly PlannedRow[] {
  return deviationTables(text).flatMap((table) => plannedInTable(table, file, runs));
}

export function auditText(text: string, file: string): TextAudit {
  const reports = deviationTables(text).map((table) => auditTable(table, file));
  return {
    rows: reports.reduce((total, report) => total + report.rows, 0),
    findings: reports.flatMap((report) => report.findings),
  };
}

function deviationSources(reader: DeviationsReader): readonly DeviationSource[] {
  return reader
    .listFiles(DEVIATIONS_DIRECTORY)
    .filter((name) => DEVIATIONS_FILE_PATTERN.test(name))
    .toSorted()
    .map((name) => {
      const file = `${DEVIATIONS_DIRECTORY}/${name}`;
      return { file, text: reader.readFile(file) };
    });
}

function plannedOf(
  reader: DeviationsReader,
  sources: readonly DeviationSource[],
): readonly PlannedRow[] {
  const registry = reader.exists(LINT_RULE_REGISTRY_FILE)
    ? registeredRuleNames(reader.readFile(LINT_RULE_REGISTRY_FILE))
    : [];
  const runs: RuleRuns = (rule) =>
    registry.includes(rule) &&
    reader.exists(`${LINT_RULE_MODULE_DIRECTORY}/${rule}.ts`) &&
    reader.exists(`${LINT_RULE_SPEC_DIRECTORY}/${rule}.spec.ts`);
  return sources.flatMap(({ file, text }) => plannedRows(text, file, runs));
}

export function audit(reader: DeviationsReader): AuditReport {
  const sources = deviationSources(reader);
  const reports = sources.map(({ file, text }) => auditText(text, file));
  const rows = reports.reduce((total, report) => total + report.rows, 0);
  const findings = reports.flatMap((report) => report.findings);
  const planned = plannedOf(reader, sources);
  if (rows > 0) return { rows, findings, planned };
  return {
    rows,
    planned,
    findings: [
      finding(
        DEVIATIONS_DIRECTORY,
        0,
        '',
        'no-rows',
        `no deviation rows found in ${DEVIATIONS_DIRECTORY}/effect-deviations*.md: the audit has nothing to check`,
      ),
    ],
  };
}

export function formatFinding(item: Pick<DeviationFinding, 'file' | 'line' | 'message'>): string {
  return `${item.file}:${String(item.line)}: ${item.message}`;
}
