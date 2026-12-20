import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  ZF_TAGS,
  expectedTagOf,
  projectFolders,
  projectProblems,
  tagProblems,
} from './support/ze-factory-tags.ts';

const tempDirs: string[] = [];

function tagsText(tags: readonly string[]): string {
  return JSON.stringify({ name: 'x', tags });
}

function workspaceWith(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'zf-tags-'));
  tempDirs.push(root);
  for (const [relative, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    writeFileSync(path.join(root, relative), text);
  }
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('ze-factory tags: unit tests generated from this BDD description: Given every project.json under ze-factory, When its tags are read, Then each has scope:tooling and exactly one zf:* tag from the known set, and its folder group matches the tag (ZFT-01, ZFT-02, ZFT-03, ZFT-04)', () => {
  it('[ZFT-01] every project under ze-factory has scope:tooling and exactly one zf tag, and the folder group matches it (valid)', () => {
    expect(projectFolders().length).toBeGreaterThanOrEqual(32);
    expect(projectProblems()).toStrictEqual([]);
  });

  it('[ZFT-02] the folder groups map to their tags and every mapped tag is a known one (valid)', () => {
    const folders: Readonly<Record<string, string>> = {
      'contracts/model': 'zf:model',
      'contracts/ports': 'zf:contract',
      'harnesses/claude': 'zf:harness',
      'adapters/git': 'zf:adapter',
      'adapters/telemetry': 'zf:adapter',
      'domain/director': 'zf:director',
      'domain/state': 'zf:domain',
      'apps/cli': 'zf:app',
      'apps/registry': 'zf:app',
      'support/testkit': 'zf:testkit',
      'support/pick': 'zf:support',
      legacy: 'zf:app',
      'legacy/agent-director': 'zf:app',
      'legacy/pick': 'zf:support',
      'legacy/process-docs': 'zf:support',
    };
    for (const [folder, tag] of Object.entries(folders)) {
      expect(expectedTagOf(folder)).toBe(tag);
      expect(ZF_TAGS).toContain(tag);
      expect(tagProblems(folder, tagsText(['scope:tooling', tag]))).toStrictEqual([]);
    }
  });

  it('[ZFT-03] a project with two zf tags, none, an unknown one, a wrong group or no scope tag is reported (invalid)', () => {
    expect(
      tagProblems('domain/state', tagsText(['scope:tooling', 'zf:domain', 'zf:app'])),
    ).toStrictEqual([
      'ze-factory/domain/state: expected exactly one zf tag, found 2: zf:domain, zf:app',
    ]);
    expect(tagProblems('domain/state', tagsText(['scope:tooling']))).toStrictEqual([
      'ze-factory/domain/state: expected exactly one zf tag, found 0: ',
    ]);
    expect(tagProblems('domain/state', tagsText(['scope:tooling', 'zf:unknown']))).toStrictEqual([
      'ze-factory/domain/state: the tag zf:unknown is not a known zf tag',
      'ze-factory/domain/state: the tag is zf:unknown, the folder group expects zf:domain',
    ]);
    expect(
      tagProblems('harnesses/claude', tagsText(['scope:tooling', 'zf:adapter'])),
    ).toStrictEqual([
      'ze-factory/harnesses/claude: the tag is zf:adapter, the folder group expects zf:harness',
    ]);
    expect(tagProblems('apps/cli', tagsText(['zf:app']))).toStrictEqual([
      'ze-factory/apps/cli: the tag scope:tooling is missing',
    ]);
  });

  it('[ZFT-04] a project.json that is not JSON, has no tags, sits in an unknown group or a deeper folder is reported, not skipped (exceptional)', () => {
    expect(tagProblems('domain/state', '{not json')).toStrictEqual([
      'ze-factory/domain/state: project.json has no readable tags list',
    ]);
    expect(tagProblems('domain/state', JSON.stringify({ name: 'x' }))).toStrictEqual([
      'ze-factory/domain/state: project.json has no readable tags list',
    ]);
    expect(tagProblems('legacy/other', tagsText(['scope:tooling', 'zf:app']))).toStrictEqual([
      'ze-factory/legacy/other: the tag is zf:app, the folder group expects a known group',
    ]);
    expect(tagProblems('extra/thing', tagsText(['scope:tooling', 'zf:app']))).toStrictEqual([
      'ze-factory/extra/thing: the tag is zf:app, the folder group expects a known group',
    ]);
    expect(
      tagProblems('domain/state/deep', tagsText(['scope:tooling', 'zf:domain'])),
    ).toStrictEqual([
      'ze-factory/domain/state/deep: the tag is zf:domain, the folder group expects a known group',
    ]);
    const root = workspaceWith({
      'domain/a/project.json': tagsText(['scope:tooling', 'zf:domain']),
      'domain/b/project.json': '[]',
      'domain/b/node_modules/c/project.json': '{',
    });
    expect(projectProblems(root)).toStrictEqual([
      'ze-factory/domain/b: project.json has no readable tags list',
    ]);
  });
});
