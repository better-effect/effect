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
import { sourceFiles, testkitImportProblems } from './support/ze-factory-scan.ts';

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

describe('ze-factory tags: unit tests generated from this BDD description: Given every project.json under ze-factory, When its tags are read, Then each has scope:tooling and exactly one zf:* tag from the known set, and its folder group matches the tag (ZFT-01, ZFT-02, ZFT-03, ZFT-04, ZFT-05)', () => {
  it('[ZFT-01] every project under ze-factory has scope:tooling and exactly one zf tag, and the folder group matches it (valid)', () => {
    expect(projectFolders().length).toBeGreaterThanOrEqual(30);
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
      'support/pricing': 'zf:support',
      'support/process-docs': 'zf:support',
      'jobs/triage': 'zf:job',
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

  it('[ZFT-05] no src file outside src/testkit imports zf-testkit or a testkit subpath, and a synthetic file that does is reported (valid, invalid and exceptional)', () => {
    expect(sourceFiles().length).toBeGreaterThan(200);
    expect(testkitImportProblems()).toStrictEqual([]);
    const root = workspaceWith({
      'domain/a/src/ok.ts': "import { x } from '@better-effect/zf-model';\n",
      'domain/a/src/bad.ts': "import { y } from '@better-effect/zf-testkit';\n",
      'domain/a/src/bad-sub.ts': "export { z } from '@better-effect/zf-jobs/testkit';\n",
      'domain/a/src/bad-rel.ts': "import { w } from './testkit/rig.ts';\n",
      'domain/a/src/testkit/rig.ts': "import { y } from '@better-effect/zf-testkit';\n",
      'domain/a/test/t.spec.ts': "import { y } from '@better-effect/zf-testkit';\n",
      'domain/b/src/dir.ts/inner.txt': 'x',
    });
    expect(testkitImportProblems(root)).toStrictEqual([
      'ze-factory/domain/a/src/bad-rel.ts: a src file outside src/testkit imports ./testkit/rig.ts',
      'ze-factory/domain/a/src/bad-sub.ts: a src file outside src/testkit imports @better-effect/zf-jobs/testkit',
      'ze-factory/domain/a/src/bad.ts: a src file outside src/testkit imports @better-effect/zf-testkit',
      'ze-factory/domain/b/src/dir.ts: the file cannot be read',
    ]);
  });
});
