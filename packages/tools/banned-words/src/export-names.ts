import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { ExceptionsError } from './errors.ts';
import { FP_WORDS } from './model.ts';
import type { Exception, ExportNameHit, Report } from './model.ts';

interface PublicName {
  readonly name: string;
  readonly line: number;
}

const FENCE_OPEN = '```ts';
const FENCE_CLOSE = '```';
const PROBLEM = 'invalid banned-words exceptions';
const DECLARATION = Object.freeze(
  /^export (?:declare )?(?:abstract class|class|const|function|interface|type|enum|namespace|let|var) ([A-Za-z_$][\w$]*)\b/,
);
const REEXPORT = Object.freeze(/^export \{ ([A-Za-z_$][\w$]*) \}/);
const LINE_BREAK = Object.freeze(/[\r\n]/);

interface Fence {
  readonly first: number;
  readonly body: readonly string[];
}

function fenceOf(lines: readonly string[]): Fence {
  const open = lines.findIndex((line) => line.startsWith(FENCE_OPEN));
  if (open < 0) {
    return { first: 0, body: [] };
  }
  const rest = lines.slice(open + 1);
  const close = rest.findIndex((line) => line.startsWith(FENCE_CLOSE));
  return { first: open + 2, body: close < 0 ? rest : rest.slice(0, close) };
}

function publicNames(text: string): readonly PublicName[] {
  const fence = fenceOf(text.split('\n'));
  const names: PublicName[] = [];
  for (const [index, line] of fence.body.entries()) {
    const name = (DECLARATION.exec(line) ?? REEXPORT.exec(line))?.[1];
    if (name !== undefined) {
      names.push({ name, line: fence.first + index });
    }
  }
  return names;
}

function nameParts(name: string): readonly string[] {
  return name
    .replaceAll('_', ' ')
    .replaceAll('$', ' ')
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/\s+/)
    .filter((part) => part.length > 0);
}

function hasRun(all: readonly string[], needle: readonly string[]): boolean {
  return all.some((_, index) => needle.every((part, offset) => all[index + offset] === part));
}

function wordsIn(name: string): readonly string[] {
  const parts = nameParts(name);
  return FP_WORDS.filter((word) => hasRun(parts, nameParts(word)));
}

function failure(message: string): SyncResult<never, ExceptionsError> {
  return err(new ExceptionsError({ message: `${PROBLEM}: ${message}` }));
}

function stringField(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function isOneLine(reason: string): boolean {
  return reason.trim().length > 0 && !LINE_BREAK.test(reason);
}

function exceptionOf(entry: unknown): Exception | undefined {
  if (!isRecord(entry)) {
    return undefined;
  }
  const packageName = stringField(entry, 'package');
  const name = stringField(entry, 'name');
  const word = stringField(entry, 'word');
  const reason = stringField(entry, 'reason');
  if (packageName === undefined || name === undefined || word === undefined) {
    return undefined;
  }
  if (reason === undefined || !FP_WORDS.includes(word) || !isOneLine(reason)) {
    return undefined;
  }
  return { package: packageName, name, word, reason };
}

export function parseExceptions(text: string): SyncResult<readonly Exception[], ExceptionsError> {
  const parsed = parseJson(text);
  if (parsed.kind === 'defect') {
    return parsed;
  }
  if (parsed.kind !== 'ok') {
    return failure('not valid JSON');
  }
  const value: unknown = parsed.value;
  if (!Array.isArray(value)) {
    return failure('expected an array');
  }
  const entries: readonly unknown[] = value;
  const exceptions: Exception[] = [];
  for (const [index, entry] of entries.entries()) {
    const exception = exceptionOf(entry);
    if (exception === undefined) {
      return failure(
        `entry ${String(index)} needs package, name, word (one of FP_WORDS) and a one-line reason`,
      );
    }
    exceptions.push(exception);
  }
  return ok(exceptions);
}

function isExcepted(
  exceptions: readonly Exception[],
  packageName: string,
  name: string,
  word: string,
): boolean {
  return exceptions.some(
    (entry) => entry.package === packageName && entry.name === name && entry.word === word,
  );
}

function reportHits(report: Report, exceptions: readonly Exception[]): readonly ExportNameHit[] {
  return publicNames(report.text).flatMap(({ name, line }) =>
    wordsIn(name)
      .filter((word) => !isExcepted(exceptions, report.package, name, word))
      .map((word) => ({ package: report.package, file: report.file, line, name, word })),
  );
}

export function exportNameHits(
  reports: readonly Report[],
  exceptions: readonly Exception[],
): readonly ExportNameHit[] {
  return reports.flatMap((report) => reportHits(report, exceptions));
}
