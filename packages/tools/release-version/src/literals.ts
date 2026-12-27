import { ok } from '@better-effect/kernel';
import { writeFile } from '@better-effect/tools-io';
import path from 'node:path';
import { RECORD_ENTRY_SOURCE } from './constants.ts';
import type { LiteralSite, ReleaseTree, VersionConstant } from './constants.ts';
import { fail } from './errors.ts';
import type { Step } from './errors.ts';
import { readText } from './manifests.ts';

interface SiteContent {
  readonly site: LiteralSite;
  readonly text: string;
  readonly versions: readonly string[];
  readonly rewrite: (version: string) => string;
}

function missingConstant(site: LiteralSite): Step<never> {
  return fail(`${site.file}: the version constant ${site.name} is not there`);
}

function singleContent(site: LiteralSite, text: string): Step<SiteContent> {
  const pattern = new RegExp(String.raw`(\bconst ${site.name}\b[^=\n]*= ')([^']*)(')`, 'u');
  const version = pattern.exec(text)?.[2];
  if (version === undefined) return missingConstant(site);
  const rewrite = (next: string): string => text.replace(pattern, `$1${next}$3`);
  return ok({ site, text, versions: [version], rewrite });
}

function recordContent(site: LiteralSite, text: string): Step<SiteContent> {
  const start = text.search(new RegExp(String.raw`\bconst ${site.name}\b`, 'u'));
  const open = start < 0 ? -1 : text.indexOf('{', start);
  const end = open < 0 ? -1 : text.indexOf('}', open);
  if (end < 0) return missingConstant(site);
  const block = text.slice(start, end);
  const entry = new RegExp(RECORD_ENTRY_SOURCE, 'gu');
  const versions = Array.from(block.matchAll(entry), (match) => String(match[2]));
  if (versions.length === 0) return missingConstant(site);
  const rewrite = (next: string): string =>
    `${text.slice(0, start)}${block.replace(entry, `$1${next}$3`)}${text.slice(end)}`;
  return ok({ site, text, versions, rewrite });
}

function siteContents(tree: ReleaseTree): Step<readonly SiteContent[]> {
  const contents: SiteContent[] = [];
  for (const site of tree.sites) {
    const text = readText(tree.root, site.file);
    if (text.kind !== 'ok') return text;
    const content =
      site.shape === 'single' ? singleContent(site, text.value) : recordContent(site, text.value);
    if (content.kind !== 'ok') return content;
    contents.push(content.value);
  }
  return ok(contents);
}

export function readVersionConstants(tree: ReleaseTree): Step<readonly VersionConstant[]> {
  const contents = siteContents(tree);
  if (contents.kind !== 'ok') return contents;
  return ok(
    contents.value.flatMap(({ site, versions }) =>
      versions.map((version) => ({ file: site.file, name: site.name, version })),
    ),
  );
}

export function syncVersionConstants(tree: ReleaseTree, version: string): Step<readonly string[]> {
  const contents = siteContents(tree);
  if (contents.kind !== 'ok') return contents;
  const changes = contents.value
    .map(({ site, text, rewrite }) => ({ file: site.file, text, next: rewrite(version) }))
    .filter((change) => change.next !== change.text);
  for (const change of changes) {
    const written = writeFile(path.join(tree.root, change.file), change.next);
    if (written.kind !== 'ok') return written;
  }
  return ok(changes.map((change) => change.file));
}
