import { err, ok, op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { isArray, isPositiveSafeInteger, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson, ToolIoError } from '@better-effect/tools-io';

type Read = (args: readonly string[]) => Op<string, ToolIoError>;

type Visit = (row: UnknownRecord, issue: number) => boolean;

interface ValidRow {
  readonly row: UnknownRecord;
  readonly issue: number;
}

interface IssueScan {
  readonly issues: Set<number>;
  readonly dependents: Map<number, Set<number>>;
}

interface RepositoryName {
  readonly owner: string;
  readonly name: string;
}

type Load = (path: string) => Promise<string>;

const PAGE_SIZE = 100;
const REPOSITORY = 'repos/better-effect/effect';
const ISSUE_LIST = `${REPOSITORY}/issues?state=all&sort=created&direction=asc`;
const EFFECT: RepositoryName = Object.freeze({ owner: 'better-effect', name: 'effect' });
const DEPENDS_LABEL: Readonly<RegExp> = Object.freeze(
  /^[\s>*-]*(?:\*\*depends on:\*\*|depends on:)/iu,
);
const NEXT_LABEL: Readonly<RegExp> = Object.freeze(/\*\*[^*\n]+:\*\*/u);
const REPOSITORY_URL: Readonly<RegExp> = Object.freeze(
  /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)$/u,
);

function rowError(path: string, index: number): ToolIoError {
  return new ToolIoError({ message: `invalid row ${String(index)} of ${path}` });
}

function pageError(path: string): ToolIoError {
  return new ToolIoError({ message: `invalid page ${path}` });
}

function readMarks(region: string, into: Set<number>): void {
  const pattern = new RegExp(String.raw`#(\d+)`, 'gu');
  let mark = pattern.exec(region);
  while (mark !== null) {
    const digits = mark[1];
    if (digits !== undefined) into.add(Number(digits));
    mark = pattern.exec(region);
  }
}

function takeNumbers(line: string, into: Set<number>): void {
  const matched = DEPENDS_LABEL.exec(line);
  if (matched !== null) {
    const from = matched.index + matched[0].length;
    const after = line.slice(from);
    const cut = after.search(NEXT_LABEL);
    readMarks(cut < 0 ? after : after.slice(0, cut), into);
  }
}

function references(body: string): readonly number[] {
  const into = new Set<number>();
  let rest = body;
  while (rest !== '') {
    const breakAt = rest.indexOf('\n');
    const line = breakAt < 0 ? rest : rest.slice(0, breakAt);
    takeNumbers(line, into);
    if (breakAt < 0) break;
    rest = rest.slice(breakAt + 1);
  }
  return [...into];
}

function ownersOf(dependents: Map<number, Set<number>>, named: number): Set<number> {
  const found = dependents.get(named);
  if (found !== undefined) return found;
  const created = new Set<number>();
  dependents.set(named, created);
  return created;
}

function noteDependents(dependents: Map<number, Set<number>>, owner: number, body: string): void {
  for (const named of references(body)) {
    if (named === owner) continue;
    ownersOf(dependents, named).add(owner);
  }
}

function validRow(value: unknown, path: string, index: number): Result<ValidRow, ToolIoError> {
  if (!isRecord(value)) return err(rowError(path, index));
  const issue = value['number'];
  if (!isPositiveSafeInteger(issue)) return err(rowError(path, index));
  return ok({ row: value, issue });
}

function parsedRows(text: string, path: string): Result<readonly unknown[], ToolIoError> {
  const parsed = parseJson(text, `invalid page ${path}`);
  if (parsed.kind === 'failure') return err(parsed.error);
  if (parsed.kind !== 'ok') return err(pageError(path));
  return isArray(parsed.value) ? ok(parsed.value) : err(pageError(path));
}

function applyRows(rows: readonly unknown[], path: string, visit: Visit): ToolIoError | undefined {
  for (const [index, value] of rows.entries()) {
    const valid = validRow(value, path, index);
    if (valid.kind !== 'ok') {
      return valid.kind === 'failure' ? valid.error : rowError(path, index);
    }
    if (!visit(valid.value.row, valid.value.issue)) return rowError(path, index);
  }
  return undefined;
}

type PullKind = 'absent' | 'pull' | 'invalid';

function pullKind(row: UnknownRecord): PullKind {
  if (!Object.hasOwn(row, 'pull_request')) return 'absent';
  const value = row['pull_request'];
  if (value === null) return 'absent';
  return isRecord(value) ? 'pull' : 'invalid';
}

function bodyText(row: UnknownRecord): string | null | undefined {
  if (!Object.hasOwn(row, 'body')) return undefined;
  const body = row['body'];
  if (body === null) return null;
  return typeof body === 'string' ? body : undefined;
}

function rememberIssue(scan: IssueScan, row: UnknownRecord, issue: number): boolean {
  const pull = pullKind(row);
  if (pull === 'invalid') return false;
  if (pull === 'pull') return true;
  const body = bodyText(row);
  if (body === undefined) return false;
  scan.issues.add(issue);
  if (body !== null && body !== '') noteDependents(scan.dependents, issue, body);
  return true;
}

function issueVisit(scan: IssueScan): Visit {
  return (row, issue) => rememberIssue(scan, row, issue);
}

function repositoryName(value: unknown): RepositoryName | undefined {
  if (typeof value !== 'string') return undefined;
  const match = REPOSITORY_URL.exec(value);
  if (match === null) return undefined;
  const owner = match[1];
  const name = match[2];
  if (owner === undefined || name === undefined) return undefined;
  return { owner, name };
}

function sameRepository(repository: RepositoryName): boolean {
  return repository.owner === EFFECT.owner && repository.name === EFFECT.name;
}

function reversedLine(owner: number, named: number): string {
  const expected = `expected #${String(owner)} blocked by #${String(named)}`;
  const found = `found #${String(named)} blocked by #${String(owner)}`;
  return `${expected}, ${found}`;
}

function rememberBlocker(
  lines: string[],
  expected: Set<number>,
  named: number,
  row: UnknownRecord,
  issue: number,
): boolean {
  const repository = repositoryName(row['repository_url']);
  if (repository === undefined) return false;
  if (!sameRepository(repository)) return true;
  if (!expected.delete(issue)) return true;
  lines.push(reversedLine(issue, named));
  return true;
}

function getArgs(path: string): readonly string[] {
  return Object.freeze(['api', '--method', 'GET', path]);
}

function pagePath(page: number, issue?: number): string {
  const query = `per_page=${String(PAGE_SIZE)}&page=${String(page)}`;
  if (issue === undefined) return `${ISSUE_LIST}&${query}`;
  return `${REPOSITORY}/issues/${String(issue)}/dependencies/blocked_by?${query}`;
}

async function readPages(
  load: Load,
  pathOf: (page: number) => string,
  visit: Visit,
): Promise<ToolIoError | undefined> {
  let page = 1;
  let short = false;
  while (!short) {
    const path = pathOf(page);
    const parsed = parsedRows(await load(path), path);
    if (parsed.kind !== 'ok') {
      return parsed.kind === 'failure' ? parsed.error : pageError(path);
    }
    const failure = applyRows(parsed.value, path, visit);
    if (failure !== undefined) return failure;
    short = parsed.value.length < PAGE_SIZE;
    page += 1;
  }
  return undefined;
}

async function collectReversals(
  load: Load,
  issues: ReadonlySet<number>,
  dependents: ReadonlyMap<number, Set<number>>,
  lines: string[],
): Promise<ToolIoError | undefined> {
  for (const [named, expected] of dependents) {
    if (!issues.has(named)) continue;
    const failure = await readPages(
      load,
      (page) => pagePath(page, named),
      (row, issue) => rememberBlocker(lines, expected, named, row, issue),
    );
    if (failure !== undefined) return failure;
  }
  return undefined;
}

function reportOf(lines: readonly string[]): readonly string[] {
  return Object.freeze([`Reversed dependencies: ${String(lines.length)}`, ...lines]);
}

export const auditDependencies: (read: Read) => Op<readonly string[], ToolIoError> = (read) =>
  op<{ errors: ToolIoError }>('audit-dependencies')(async (ctx): Promise<readonly string[]> => {
    const scan: IssueScan = { issues: new Set<number>(), dependents: new Map() };
    const lines: string[] = [];
    const load = async (path: string): Promise<string> => {
      const text = await ctx.use(read(getArgs(path)));
      ctx.signal.throwIfAborted();
      return text;
    };
    const listed = await readPages(load, (page) => pagePath(page), issueVisit(scan));
    if (listed !== undefined) return ctx.fail(listed);
    const blocked = await collectReversals(load, scan.issues, scan.dependents, lines);
    if (blocked !== undefined) return ctx.fail(blocked);
    ctx.signal.throwIfAborted();
    return reportOf(lines);
  });
