import { causeOf, ok, panic } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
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
import {
  DOC_CODE_EXTENSIONS,
  DOC_DIRECTORIES,
  DOC_EXTENSIONS,
  FINDING_ID,
  GENERATED_FROM_BUNDLES,
  MAPPING_DIRECTORY,
  SKIPPED_DIRECTORIES,
  SOURCE_EXTENSIONS,
} from './model.ts';
import type { Finding, Hit, ScanOptions } from './model.ts';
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
  root: string,
  entry: DirectoryEntry,
  relative: string,
  extensions: readonly string[],
): Step<readonly string[]> {
  if (entry.kind !== 'directory') {
    return ok(extensions.some((extension) => entry.name.endsWith(extension)) ? [relative] : []);
  }
  const skipped =
    SKIPPED_DIRECTORIES.includes(entry.name) || GENERATED_FROM_BUNDLES.includes(relative);
  return skipped ? ok([]) : listFiles(root, relative, extensions);
}

function listFiles(
  root: string,
  directory: string,
  extensions: readonly string[],
): Step<readonly string[]> {
  const absolute = path.join(root, directory);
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
    const found = entryFiles(root, entry, `${directory}/${entry.name}`, extensions);
    if (found.kind !== 'ok') {
      return found;
    }
    out.push(...found.value);
  }
  return ok(out.toSorted());
}

function packageNames(root: string): Step<readonly string[]> {
  const packages = path.join(root, 'packages');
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

function readmeHits(root: string, name: string): Step<readonly Hit[]> {
  const readme = `packages/${name}/README.md`;
  const text = readExisting(root, readme);
  if (text.kind !== 'ok') {
    return text;
  }
  if (text.value === undefined) {
    return ok([]);
  }
  const lines = sourceLines(text.value);
  return ok([...proseHits(readme, lines, 1), ...onExitProseHits(readme, lines, 1)]);
}

function sourceFileHits(file: string, text: string): Hit[] {
  return file.startsWith(`${MAPPING_DIRECTORY}/`)
    ? mappingHits(file, text)
    : [...exportHits(file, text), ...onExitCodeHits(file, text, 1)];
}

function packageSourceHits(root: string, name: string): Step<readonly Hit[]> {
  const files = listFiles(root, `packages/${name}/src`, SOURCE_EXTENSIONS);
  if (files.kind !== 'ok') {
    return files;
  }
  const hits: Hit[] = [];
  for (const file of files.value) {
    const text = unreadable(readText(path.join(root, file)));
    if (text.kind !== 'ok') {
      return text;
    }
    hits.push(...sourceFileHits(file, text.value));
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

function docHits(root: string): Step<readonly Hit[]> {
  const hits: Hit[] = [];
  for (const directory of DOC_DIRECTORIES) {
    const files = listFiles(root, directory, DOC_EXTENSIONS);
    if (files.kind !== 'ok') {
      return files;
    }
    for (const file of files.value) {
      const text = unreadable(readText(path.join(root, file)));
      if (text.kind !== 'ok') {
        return text;
      }
      hits.push(...docFileHits(file, text.value));
    }
  }
  return ok(hits);
}

function packageHits(root: string): Step<readonly Hit[]> {
  const names = packageNames(root);
  if (names.kind !== 'ok') {
    return names;
  }
  const hits: Hit[] = [];
  for (const name of names.value) {
    const readme = readmeHits(root, name);
    if (readme.kind !== 'ok') {
      return readme;
    }
    const sources = packageSourceHits(root, name);
    if (sources.kind !== 'ok') {
      return sources;
    }
    hits.push(...readme.value, ...sources.value);
  }
  return ok(hits);
}

function collectHits(root: string): Step<readonly Hit[]> {
  const fromPackages = packageHits(root);
  if (fromPackages.kind !== 'ok') {
    return fromPackages;
  }
  const fromDocs = docHits(root);
  if (fromDocs.kind !== 'ok') {
    return fromDocs;
  }
  return ok([...fromPackages.value, ...fromDocs.value]);
}

export function scan(options: ScanOptions): Step<readonly Finding[]> {
  const hits = collectHits(options.root);
  if (hits.kind !== 'ok') {
    return hits;
  }
  return ok(
    hits.value.map((hit) => ({
      id: FINDING_ID,
      file: hit.file,
      line: hit.line,
      word: hit.word.word,
      fix: hit.word.fix,
    })),
  );
}

function formatFinding(finding: Finding): string {
  return `${finding.file}:${String(finding.line)}: ${finding.id} "${finding.word}": ${finding.fix}`;
}

export function main(args: readonly string[], cwd: string): number {
  const unknown = args.filter((arg) => arg !== '--json');
  if (unknown.length > 0) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return 2;
  }
  const result = scan({ root: cwd });
  if (result.kind !== 'ok') return panic(causeOf(result));
  const findings = result.value;
  if (args.includes('--json')) {
    console.log(JSON.stringify(findings));
  } else {
    for (const finding of findings) {
      console.error(formatFinding(finding));
    }
    console.log(`banned words: ${String(findings.length)} findings`);
  }
  return findings.length > 0 ? 1 : 0;
}
