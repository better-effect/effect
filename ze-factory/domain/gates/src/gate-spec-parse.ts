import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { failedTasksOf, uncolored } from './gate-parse.ts';
import { isReportHeader, readReport } from './gate-rstest-report.ts';
import type { ReportFailure } from './gate-rstest-report.ts';

export interface FailedCase {
  readonly title: string | undefined;
  readonly types: readonly string[];
  readonly messages: readonly string[];
  readonly files: readonly string[];
}

export interface SpecFailure {
  readonly path: string;
  readonly repoPath: string | undefined;
  readonly folder: string | undefined;
  readonly task: string | undefined;
  readonly onlyTimeouts: boolean;
  readonly cases: readonly FailedCase[];
}

export interface FailureReport {
  readonly specs: readonly SpecFailure[];
  readonly unread: readonly string[];
  readonly otherTasks: readonly string[];
  readonly notRun: readonly string[];
}

export interface LogPlace {
  readonly root: string;
  readonly projectRoots: ReadonlyMap<string, string>;
  readonly fullLogs: ReadonlyMap<string, string>;
}

interface Found {
  readonly path: string;
  readonly folder: string | undefined;
  readonly timeout: boolean;
  readonly cases: readonly FailedCase[];
}

interface Analysis {
  readonly found: readonly Found[];
  readonly complete: boolean;
}

const TASK_HEADER: Readonly<RegExp> = Object.freeze(/^> nx run (\S+)\s*$/u);
const BOUNDARY_MARK: Readonly<RegExp> = Object.freeze(/^[✔✖]\s+nx run /u);
const TEST_TASK: Readonly<RegExp> = Object.freeze(/^[^:\s]+:(?:test|e2e)(?:[-:]\S*)?$/u);
const FAIL_LINE: Readonly<RegExp> = Object.freeze(/^\s*FAIL\s+(\S+)/u);
const FILE_MARK: Readonly<RegExp> = Object.freeze(/^\s*[✗×]\s+(\S+)(?:\s+\(\d+\))?\s*$/u);
const CANDIDATE: Readonly<RegExp> = Object.freeze(/^\s*"(?:path|testPath)":\s*"([^"]{1,500})"/u);
const RUNTIME: Readonly<RegExp> = Object.freeze(/^runtime: (\{.*\})\s*$/u);
const NOT_RUN = 'Tasks not run because';
const LIST_ITEM: Readonly<RegExp> = Object.freeze(/^-\s+(\S+)\s*$/u);
const TOKEN_BREAK: Readonly<RegExp> = Object.freeze(/[\s"'`()<>,;|]+/u);
const SPEC_END = '.spec.ts';
const TOKEN_LIMIT = 1000;
const TIMEOUT_WORDS: readonly string[] = Object.freeze([
  'Worker did not start within',
  'ETIMEDOUT',
  'test timed out in',
]);

export function isTestTask(name: string): boolean {
  return TEST_TASK.test(name);
}

export function projectOf(task: string): string {
  return task.split(':')[0] ?? task;
}

export function targetOf(task: string): string {
  return task.slice(projectOf(task).length + 1);
}

function specOfToken(token: string): string | undefined {
  if (token.length > TOKEN_LIMIT) return undefined;
  const at = token.indexOf(SPEC_END);
  if (at <= 0) return undefined;
  const end = at + SPEC_END.length;
  return /^(?::\d+)*$/u.test(token.slice(end)) ? token.slice(0, end) : undefined;
}

function specsOnLine(line: string): readonly string[] {
  return line
    .split(TOKEN_BREAK)
    .flatMap((token) => specOfToken(token) ?? [])
    .filter((spec, at, all) => all.indexOf(spec) === at);
}

function shapedSpec(line: string): string | undefined {
  const token = (FAIL_LINE.exec(line) ?? FILE_MARK.exec(line))?.[1];
  return token === undefined ? undefined : specOfToken(token);
}

function looseFound(lines: readonly string[]): readonly Found[] {
  const found: Found[] = [];
  for (const line of lines) {
    const shaped = shapedSpec(line);
    if (shaped !== undefined) {
      found.push({ path: shaped, folder: undefined, timeout: false, cases: [] });
      continue;
    }
    if (!TIMEOUT_WORDS.some((word) => line.includes(word))) continue;
    for (const spec of specsOnLine(line))
      found.push({ path: spec, folder: undefined, timeout: true, cases: [] });
  }
  return found;
}

function candidatesIn(lines: readonly string[]): readonly Found[] {
  return lines.flatMap((line) => {
    const named = CANDIDATE.exec(line)?.[1];
    const spec = named === undefined ? undefined : specOfToken(named);
    return spec === undefined ? [] : [{ path: spec, folder: undefined, timeout: false, cases: [] }];
  });
}

function folderOf(line: string): string | undefined {
  const text = RUNTIME.exec(line)?.[1];
  if (text === undefined) return undefined;
  const parsed = settleSync((): unknown => JSON.parse(text));
  const cwd = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['cwd'] : undefined;
  return typeof cwd === 'string' ? cwd : undefined;
}

interface Region {
  readonly folder: string | undefined;
  readonly lines: string[];
}

function regionsOf(lines: readonly string[]): {
  readonly loose: readonly string[];
  readonly regions: readonly Region[];
} {
  const loose: string[] = [];
  const regions: Region[] = [];
  let folder: string | undefined;
  let current: Region | undefined;
  for (const line of lines) {
    folder = folderOf(line) ?? folder;
    if (isReportHeader(line)) {
      current = { folder, lines: [] };
      regions.push(current);
    } else if (current === undefined) {
      loose.push(line);
    } else {
      current.lines.push(line);
    }
  }
  return { loose, regions };
}

function caseOf(failure: ReportFailure): FailedCase {
  const { title, types, messages, files } = failure;
  return { title, types, messages, files };
}

function analysisOf(lines: readonly string[]): Analysis {
  const { loose, regions } = regionsOf(lines);
  const reads = regions.map((region) => ({
    folder: region.folder,
    read: readReport(region.lines),
  }));
  const found = reads.flatMap(({ folder, read }) =>
    read.failures.map((failure) => ({
      path: failure.path,
      folder,
      timeout: failure.timeout,
      cases: [caseOf(failure)],
    })),
  );
  const named = [...found, ...looseFound(loose)];
  const cut = candidatesIn(loose);
  return {
    found: named.length > 0 ? named : cut,
    complete: reads.every(({ read }) => read.complete) && (named.length > 0 || cut.length === 0),
  };
}

interface Sections {
  readonly byTask: ReadonlyMap<string, readonly string[]>;
  readonly outside: readonly string[];
}

function isBoundary(line: string): boolean {
  return line.startsWith(' NX ') || line.startsWith('> nx run ') || BOUNDARY_MARK.test(line);
}

function sectionsOf(lines: readonly string[]): Sections {
  const byTask = new Map<string, string[]>();
  const outside: string[] = [];
  let open: string[] | undefined;
  for (const line of lines) {
    const task = TASK_HEADER.exec(line)?.[1];
    if (task !== undefined) {
      open = [];
      byTask.set(task, open);
      continue;
    }
    if (isBoundary(line)) open = undefined;
    (open ?? outside).push(line);
  }
  return { byTask, outside };
}

function notRunOf(lines: readonly string[]): readonly string[] {
  const names: string[] = [];
  let listing = false;
  for (const line of lines) {
    const text = line.trim();
    if (text.startsWith(NOT_RUN)) {
      listing = true;
      continue;
    }
    if (!listing || text === '') continue;
    const item = LIST_ITEM.exec(text)?.[1];
    if (item === undefined) listing = false;
    else names.push(item);
  }
  return names;
}

function insideRoot(root: string, target: string): string | undefined {
  const relative = path.relative(root, target);
  return relative === '' || relative.startsWith('..') || path.isAbsolute(relative)
    ? undefined
    : relative.split(path.sep).join('/');
}

function baseOf(found: Found, task: string | undefined, place: LogPlace): string | undefined {
  if (found.folder !== undefined) return found.folder;
  const root = task === undefined ? undefined : place.projectRoots.get(projectOf(task));
  return root === undefined ? undefined : path.join(place.root, root);
}

function absoluteOf(found: Found, base: string | undefined): string | undefined {
  if (path.isAbsolute(found.path)) return found.path;
  return base === undefined ? undefined : path.resolve(base, found.path);
}

function specOf(found: Found, task: string | undefined, place: LogPlace): SpecFailure {
  const base = baseOf(found, task, place);
  const absolute = absoluteOf(found, base);
  const repoPath = absolute === undefined ? undefined : insideRoot(place.root, absolute);
  const folder =
    base !== undefined && insideRoot(place.root, base) !== undefined ? base : undefined;
  return {
    path: found.path,
    repoPath,
    folder,
    task,
    onlyTimeouts: found.timeout,
    cases: found.cases,
  };
}

function merged(specs: readonly SpecFailure[]): readonly SpecFailure[] {
  const byKey = new Map<string, SpecFailure>();
  for (const spec of specs) {
    const key = spec.repoPath ?? `${spec.task ?? ''}|${spec.path}`;
    const old = byKey.get(key);
    byKey.set(
      key,
      old === undefined
        ? spec
        : {
            ...old,
            onlyTimeouts: old.onlyTimeouts && spec.onlyTimeouts,
            cases: [...old.cases, ...spec.cases],
          },
    );
  }
  return [...byKey.values()];
}

function notRunUnread(notRun: readonly string[], failed: readonly string[]): readonly string[] {
  return notRun
    .filter(isTestTask)
    .filter((name) => {
      const prefix = `${targetOf(name)}-`;
      return !failed.some(
        (other) => projectOf(other) === projectOf(name) && targetOf(other).startsWith(prefix),
      );
    })
    .map((name) => `${name} (not run)`);
}

interface TaskRead {
  readonly specs: readonly SpecFailure[];
  readonly unread: boolean;
}

function taskRead(name: string, own: readonly string[] | undefined, place: LogPlace): TaskRead {
  const analysis = own === undefined ? undefined : analysisOf(own);
  const found = analysis?.found ?? [];
  return {
    specs: found.map((one) => specOf(one, name, place)),
    unread: analysis === undefined || !analysis.complete || found.length === 0,
  };
}

export function failureReportOf(log: string, place: LogPlace): FailureReport {
  const plain = uncolored(log);
  const lines = plain.split(/\r?\n/u);
  const sections = sectionsOf(lines);
  const failedNames = failedTasksOf(plain).map((task) => task.name);
  const testNames = new Set(failedNames.filter(isTestTask));
  const outside = analysisOf(sections.outside);
  const specs: SpecFailure[] = outside.found.map((found) => specOf(found, undefined, place));
  const unread: string[] = outside.complete ? [] : ['the log'];
  const names = new Set([...testNames, ...[...sections.byTask.keys()].filter(isTestTask)]);
  for (const name of names) {
    const own = sections.byTask.get(name) ?? place.fullLogs.get(name)?.split(/\r?\n/u);
    const read = taskRead(name, own, place);
    specs.push(...read.specs);
    if (testNames.has(name) && read.unread) unread.push(name);
  }
  unread.push(...notRunUnread(notRunOf(lines), failedNames));
  return {
    specs: merged(specs),
    unread,
    otherTasks: failedNames.filter((name) => !isTestTask(name)),
    notRun: notRunOf(lines).filter((name) => !failedNames.includes(name)),
  };
}
