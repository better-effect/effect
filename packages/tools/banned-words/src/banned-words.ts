import { causeOf, ok, op, panic } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { ToolMain } from '@better-effect/tools-entry';
import { entryKind, listEntries, readText } from '@better-effect/tools-io';
import type { DirectoryEntry, EntryKind, ToolIoError } from '@better-effect/tools-io';
import path from 'node:path';
import {
  exportHits,
  isMappingDataKey,
  lineOf,
  onExitCodeHits,
  parseSource,
  sourceLines,
} from './code-hits.ts';
import { BannedWordsFoundError } from './errors.ts';
import type { BannedWordsFailure, ExceptionsError } from './errors.ts';
import { exportNameHits, parseExceptions } from './export-names.ts';
import { locationsOf } from './locations.ts';
import {
  DOC_CODE_EXTENSIONS,
  DOC_EXTENSIONS,
  FINDING_ID,
  FP_REPLACEMENT,
  SKIPPED_DIRECTORIES,
  SOURCE_EXTENSIONS,
} from './model.ts';
import type { Exception, Finding, Hit, Report, ScanOptions } from './model.ts';
import { onExitProseHits, proseHits } from './prose-hits.ts';
import ts from 'typescript';

type Step<A> = SyncResult<A, never>;

function unreadable<A>(result: SyncResult<A, ToolIoError>): Step<A> {
  return result.kind === 'failure' ? { kind: 'defect', defect: result.error } : result;
}

function pathKind(target: string): Step<EntryKind> {
  return unreadable(entryKind(target, true));
}

function entryFiles(
  where: ScanOptions,
  entry: DirectoryEntry,
  relative: string,
  extensions: readonly string[],
): Step<readonly string[]> {
  if (entry.kind !== 'directory') {
    return ok(extensions.some((extension) => entry.name.endsWith(extension)) ? [relative] : []);
  }
  const skipped = SKIPPED_DIRECTORIES.includes(entry.name) || where.generated.includes(relative);
  return skipped ? ok([]) : listFiles(where, relative, extensions);
}

function listFiles(
  where: ScanOptions,
  directory: string,
  extensions: readonly string[],
): Step<readonly string[]> {
  const absolute = path.join(where.root, directory);
  const kind = pathKind(absolute);
  if (kind.kind !== 'ok') {
    return kind;
  }
  if (kind.value !== 'directory') {
    return ok([]);
  }
  const entries = unreadable(listEntries(absolute));
  if (entries.kind !== 'ok') {
    return entries;
  }
  const out: string[] = [];
  for (const entry of entries.value) {
    const found = entryFiles(where, entry, `${directory}/${entry.name}`, extensions);
    if (found.kind !== 'ok') {
      return found;
    }
    out.push(...found.value);
  }
  return ok(out.toSorted());
}

function packageNames(root: string, folder: string): Step<readonly string[]> {
  const packages = path.join(root, folder);
  const kind = pathKind(packages);
  if (kind.kind !== 'ok') {
    return kind;
  }
  if (kind.value === 'missing') {
    return ok([]);
  }
  const entries = unreadable(listEntries(packages));
  if (entries.kind !== 'ok') {
    return entries;
  }
  return ok(
    entries.value
      .filter((entry) => entry.kind === 'directory')
      .map((entry) => entry.name)
      .toSorted(),
  );
}

function readExisting(root: string, file: string): Step<string | undefined> {
  const kind = pathKind(path.join(root, file));
  if (kind.kind !== 'ok') {
    return kind;
  }
  return kind.value === 'missing' ? ok(undefined) : unreadable(readText(path.join(root, file)));
}

function mappingHits(file: string, text: string): Hit[] {
  const source = parseSource(file, text);
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const start = node.getStart(source);
      const lines = sourceLines(node.getText(source));
      hits.push(...proseHits(file, lines, lineOf(source, start)));
      if (!isMappingDataKey(node)) {
        hits.push(...onExitProseHits(file, lines, lineOf(source, start)));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...hits, ...onExitCodeHits(file, text, 1)];
}

function readmeHits(where: ScanOptions, name: string): Step<readonly Hit[]> {
  const readme = `${where.packages}/${name}/README.md`;
  const text = readExisting(where.root, readme);
  if (text.kind !== 'ok') {
    return text;
  }
  if (text.value === undefined) {
    return ok([]);
  }
  const lines = sourceLines(text.value);
  return ok([...proseHits(readme, lines, 1), ...onExitProseHits(readme, lines, 1)]);
}

function sourceFileHits(file: string, text: string, mapping: string): Hit[] {
  return file.startsWith(`${mapping}/`)
    ? mappingHits(file, text)
    : [...exportHits(file, text), ...onExitCodeHits(file, text, 1)];
}

function packageSourceHits(where: ScanOptions, name: string): Step<readonly Hit[]> {
  const files = listFiles(where, `${where.packages}/${name}/src`, SOURCE_EXTENSIONS);
  if (files.kind !== 'ok') {
    return files;
  }
  const hits: Hit[] = [];
  for (const file of files.value) {
    const text = unreadable(readText(path.join(where.root, file)));
    if (text.kind !== 'ok') {
      return text;
    }
    hits.push(...sourceFileHits(file, text.value, where.mapping));
  }
  return ok(hits);
}

function docFileHits(file: string, text: string): Hit[] {
  const lines = sourceLines(text);
  return [
    ...proseHits(file, lines, 1),
    ...(DOC_CODE_EXTENSIONS.some((extension) => file.endsWith(extension))
      ? onExitCodeHits(file, text, 1)
      : onExitProseHits(file, lines, 1)),
  ];
}

function docHits(where: ScanOptions): Step<readonly Hit[]> {
  const hits: Hit[] = [];
  for (const directory of where.docs) {
    const files = listFiles(where, directory, DOC_EXTENSIONS);
    if (files.kind !== 'ok') {
      return files;
    }
    for (const file of files.value) {
      const text = unreadable(readText(path.join(where.root, file)));
      if (text.kind !== 'ok') {
        return text;
      }
      hits.push(...docFileHits(file, text.value));
    }
  }
  return ok(hits);
}

function packageHits(where: ScanOptions): Step<readonly Hit[]> {
  const names = packageNames(where.root, where.packages);
  if (names.kind !== 'ok') {
    return names;
  }
  const hits: Hit[] = [];
  for (const name of names.value) {
    const readme = readmeHits(where, name);
    if (readme.kind !== 'ok') {
      return readme;
    }
    const sources = packageSourceHits(where, name);
    if (sources.kind !== 'ok') {
      return sources;
    }
    hits.push(...readme.value, ...sources.value);
  }
  return ok(hits);
}

function collectHits(where: ScanOptions): Step<readonly Hit[]> {
  const fromPackages = packageHits(where);
  if (fromPackages.kind !== 'ok') {
    return fromPackages;
  }
  const fromDocs = docHits(where);
  if (fromDocs.kind !== 'ok') {
    return fromDocs;
  }
  return ok([...fromPackages.value, ...fromDocs.value]);
}

function readReports(where: ScanOptions): Step<readonly Report[]> {
  const folder = where.apiReports;
  if (folder === undefined) {
    return ok([]);
  }
  const names = packageNames(where.root, folder);
  if (names.kind !== 'ok') {
    return names;
  }
  const reports: Report[] = [];
  for (const name of names.value) {
    const file = `${folder}/${name}/etc/${name}.api.md`;
    const text = readExisting(where.root, file);
    if (text.kind !== 'ok') {
      return text;
    }
    if (text.value !== undefined) {
      reports.push({ package: name, file, text: text.value });
    }
  }
  return ok(reports);
}

function readExceptions(where: ScanOptions): SyncResult<readonly Exception[], ExceptionsError> {
  if (where.exceptionsFile === undefined) {
    return ok([]);
  }
  const text = readExisting(where.root, where.exceptionsFile);
  if (text.kind !== 'ok') {
    return text;
  }
  return text.value === undefined ? ok([]) : parseExceptions(text.value);
}

export function scan(options: ScanOptions): SyncResult<readonly Finding[], ExceptionsError> {
  const hits = collectHits(options);
  if (hits.kind !== 'ok') {
    return hits;
  }
  const reports = readReports(options);
  if (reports.kind !== 'ok') {
    return reports;
  }
  const exceptions = readExceptions(options);
  if (exceptions.kind !== 'ok') {
    return exceptions;
  }
  return ok([
    ...hits.value.map((hit) => ({
      id: FINDING_ID,
      file: hit.file,
      line: hit.line,
      word: hit.word.word,
      fix: hit.word.fix,
    })),
    ...exportNameHits(reports.value, exceptions.value).map((hit) => ({
      id: FINDING_ID,
      file: hit.file,
      line: hit.line,
      word: hit.word,
      fix: FP_REPLACEMENT,
      name: hit.name,
    })),
  ]);
}

function formatFinding(finding: Finding): string {
  const base = `${finding.file}:${String(finding.line)}: ${finding.id} "${finding.word}": ${finding.fix}`;
  return finding.name === undefined ? base : `${base} (exported name ${finding.name})`;
}

function printFindings(findings: readonly Finding[], json: boolean): void {
  if (json) {
    console.log(JSON.stringify(findings));
    return;
  }
  for (const finding of findings) {
    console.error(formatFinding(finding));
  }
  console.log(`banned words: ${String(findings.length)} findings`);
}

export const checkBannedWords: ToolMain<BannedWordsFailure> = Object.freeze(
  op<{
    errors: BannedWordsFailure;
    deps: { readonly args: readonly string[]; readonly cwd: string };
    // eslint-disable-next-line @typescript-eslint/require-await -- an op handler must return a promise, and the scan is synchronous
  }>('banned-words')(async (ctx) => {
    const { args, cwd } = ctx.deps;
    const parsed = locationsOf(args);
    if (parsed.kind !== 'ok') return ctx.fail(parsed.error);
    const result = scan({ ...parsed.value.locations, root: cwd });
    if (result.kind === 'failure') return ctx.fail(result.error);
    if (result.kind !== 'ok') return panic(causeOf(result));
    const findings = result.value;
    printFindings(findings, parsed.value.json);
    if (findings.length > 0) {
      const message = `${String(findings.length)} findings`;
      return ctx.fail(new BannedWordsFoundError({ message }));
    }
    return undefined;
  }),
);
