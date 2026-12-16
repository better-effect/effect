import { causeOf, err, ok, panic } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { entryKind, listEntries, mapIoError, parseJson, readText } from '@better-effect/tools-io';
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
import { AllowListError } from './errors.ts';
import { locationsOf } from './locations.ts';
import {
  DATE,
  DOC_CODE_EXTENSIONS,
  DOC_EXTENSIONS,
  FINDING_ID,
  SKIPPED_DIRECTORIES,
  SOURCE_EXTENSIONS,
} from './model.ts';
import type { AllowEntry, Finding, Hit, ScanOptions } from './model.ts';
import { onExitProseHits, proseHits } from './prose-hits.ts';
import ts from 'typescript';
import { isRecord } from '@better-effect/kernel/guards';

type Step<A> = SyncResult<A, AllowListError>;

function unreadable<A>(result: SyncResult<A, ToolIoError>): Step<A> {
  return result.kind === 'failure' ? { kind: 'defect', defect: result.error } : result;
}

function pathKind(target: string): Step<EntryKind> {
  return unreadable(entryKind(target, true));
}

function toPosix(relative: string): string {
  return relative.split(path.sep).join('/');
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

function packageNames(where: ScanOptions): Step<readonly string[]> {
  const packages = path.join(where.root, where.packages);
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
  const names = packageNames(where);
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

function allowEntryOf(entry: unknown, index: number): Step<AllowEntry> {
  const value = (key: string): unknown => (isRecord(entry) ? entry[key] : undefined);
  const file = value('file');
  const match = value('text');
  const reason = value('reason');
  const expires = value('expires');
  if (
    typeof file !== 'string' ||
    typeof match !== 'string' ||
    match === '' ||
    typeof reason !== 'string' ||
    typeof expires !== 'string' ||
    !DATE.test(expires)
  ) {
    return err(
      new AllowListError({
        message: `invalid banned-words allow-list: entry ${String(index)} needs file, text, reason and expires (YYYY-MM-DD)`,
      }),
    );
  }
  return ok({ file, text: match, reason, expires });
}

export function parseAllowList(text: string): Step<readonly AllowEntry[]> {
  const parsed = mapIoError(
    parseJson(text, 'invalid banned-words allow-list: not valid JSON'),
    (failure) => new AllowListError({ message: failure.message }),
  );
  if (parsed.kind !== 'ok') {
    return parsed;
  }
  const data = parsed.value;
  if (!Array.isArray(data)) {
    return err(
      new AllowListError({ message: 'invalid banned-words allow-list: expected an array' }),
    );
  }
  const entries: AllowEntry[] = [];
  for (const [index, entry] of data.entries()) {
    const checked = allowEntryOf(entry, index);
    if (checked.kind !== 'ok') {
      return checked;
    }
    entries.push(checked.value);
  }
  return ok(entries);
}

function readAllowList(where: ScanOptions): Step<readonly AllowEntry[]> {
  const text = readExisting(where.root, where.allowList);
  if (text.kind !== 'ok') {
    return text;
  }
  return text.value === undefined ? ok([]) : parseAllowList(text.value);
}

export function scan(options: ScanOptions): Step<readonly Finding[]> {
  const allowList = readAllowList(options);
  if (allowList.kind !== 'ok') {
    return allowList;
  }
  const hits = collectHits(options);
  if (hits.kind !== 'ok') {
    return hits;
  }
  const findings: Finding[] = [];
  for (const hit of hits.value) {
    const entry = allowList.value.find(
      (candidate) => candidate.file === toPosix(hit.file) && hit.source.includes(candidate.text),
    );
    if (entry !== undefined && entry.expires >= options.today) {
      continue;
    }
    const finding: Finding = {
      id: FINDING_ID,
      file: hit.file,
      line: hit.line,
      word: hit.word.word,
      fix: hit.word.fix,
    };
    findings.push(entry === undefined ? finding : { ...finding, expired: entry.expires });
  }
  return ok(findings);
}

function formatFinding(finding: Finding): string {
  const note =
    finding.expired === undefined ? '' : ` (allow-list entry expired ${finding.expired})`;
  return `${finding.file}:${String(finding.line)}: ${finding.id} "${finding.word}": ${finding.fix}${note}`;
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function main(args: readonly string[], cwd: string, today: string = todayUtc()): number {
  const parsed = locationsOf(args);
  if (typeof parsed === 'string') {
    console.error(parsed);
    return 2;
  }
  const result = scan({ ...parsed.locations, root: cwd, today });
  if (result.kind === 'failure') {
    console.error(result.error.message);
    return 2;
  }
  if (result.kind !== 'ok') return panic(causeOf(result));
  const findings = result.value;
  if (parsed.json) {
    console.log(JSON.stringify(findings));
  } else {
    for (const finding of findings) {
      console.error(formatFinding(finding));
    }
    console.log(`banned words: ${String(findings.length)} findings`);
  }
  return findings.length > 0 ? 1 : 0;
}
