import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';

export const ZE_FACTORY_ROOT = path.resolve(import.meta.dirname, '../../../../../ze-factory');

export const ZF_TAGS: readonly string[] = Object.freeze([
  'zf:model',
  'zf:contract',
  'zf:harness',
  'zf:adapter',
  'zf:domain',
  'zf:director',
  'zf:testkit',
  'zf:app',
  'zf:support',
]);

const SCOPE_TAG = 'scope:tooling';
const ZF_PREFIX = 'zf:';
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules', 'out-tsc', 'test']);

const LEGACY_TAGS: Readonly<Record<string, string>> = Object.freeze({
  legacy: 'zf:app',
  'legacy/agent-director': 'zf:app',
  'legacy/pick': 'zf:support',
  'legacy/process-docs': 'zf:support',
});

const GROUP_TAGS: Readonly<Record<string, string>> = Object.freeze({
  contracts: 'zf:contract',
  harnesses: 'zf:harness',
  adapters: 'zf:adapter',
  domain: 'zf:domain',
  apps: 'zf:app',
  support: 'zf:support',
});

const FOLDER_TAGS: Readonly<Record<string, string>> = Object.freeze({
  'contracts/model': 'zf:model',
  'domain/director': 'zf:director',
  'support/testkit': 'zf:testkit',
});

export function expectedTagOf(folder: string): string | undefined {
  const exact = FOLDER_TAGS[folder] ?? LEGACY_TAGS[folder];
  if (exact !== undefined) return exact;
  const [group = '', ...rest] = folder.split('/');
  return group === 'legacy' || rest.length !== 1 ? undefined : GROUP_TAGS[group];
}

function tagsOf(text: string): readonly unknown[] | undefined {
  const parsed = settleSync((): unknown => JSON.parse(text));
  const tags = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['tags'] : undefined;
  return Array.isArray(tags) ? tags : undefined;
}

export function tagProblems(folder: string, text: string): readonly string[] {
  const tags = tagsOf(text);
  if (tags === undefined) return [`ze-factory/${folder}: project.json has no readable tags list`];
  const problems: string[] = [];
  if (!tags.includes(SCOPE_TAG))
    problems.push(`ze-factory/${folder}: the tag ${SCOPE_TAG} is missing`);
  const zfTags = tags.filter(
    (tag): tag is string => typeof tag === 'string' && tag.startsWith(ZF_PREFIX),
  );
  if (zfTags.length !== 1) {
    problems.push(
      `ze-factory/${folder}: expected exactly one zf tag, found ${String(zfTags.length)}: ${zfTags.join(', ')}`,
    );
    return problems;
  }
  const [tag = ''] = zfTags;
  if (!ZF_TAGS.includes(tag))
    problems.push(`ze-factory/${folder}: the tag ${tag} is not a known zf tag`);
  const expected = expectedTagOf(folder);
  if (expected !== tag) {
    problems.push(
      `ze-factory/${folder}: the tag is ${tag}, the folder group expects ${expected ?? 'a known group'}`,
    );
  }
  return problems;
}

export function projectFolders(root: string = ZE_FACTORY_ROOT, relative = ''): readonly string[] {
  const folder = path.join(root, relative);
  const entries = readdirSync(folder, { withFileTypes: true });
  const own = entries.some((entry) => entry.isFile() && entry.name === 'project.json')
    ? [relative]
    : [];
  const nested = entries
    .filter((entry) => entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name))
    .flatMap((entry) =>
      projectFolders(root, relative === '' ? entry.name : `${relative}/${entry.name}`),
    );
  return [...own, ...nested].toSorted();
}

export function projectProblems(root: string = ZE_FACTORY_ROOT): readonly string[] {
  return projectFolders(root).flatMap((folder) =>
    tagProblems(folder, readFileSync(path.join(root, folder, 'project.json'), 'utf8')),
  );
}
