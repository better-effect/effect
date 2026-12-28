import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { ZE_FACTORY_ROOT, projectFolders } from './support/ze-factory-tags.ts';

const REPO_ROOT = path.dirname(ZE_FACTORY_ROOT);
const NOTICES: readonly string[] = Object.freeze([
  'ze-factory/LICENSE',
  'ze-factory/support/LICENSE',
  'ai-sdlc/LICENSE',
]);

function licenseProblems(folder: string, text: string): readonly string[] {
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) {
    return [`ze-factory/${folder}: package.json is not readable`];
  }
  const problems: string[] = [];
  if (parsed.value['license'] !== 'UNLICENSED') {
    problems.push(`ze-factory/${folder}: the license is not UNLICENSED`);
  }
  if (parsed.value['private'] !== true) {
    problems.push(`ze-factory/${folder}: the package is not private`);
  }
  return problems;
}

describe('ze-factory licenses: unit tests generated from this BDD description: Given every package under ze-factory and the notices of ze-factory and ai-sdlc, When the manifests and the notices are read, Then each package says UNLICENSED and private (ZFL-01), a manifest with another license, with no license, that is public or that is not JSON is a problem (ZFL-02), and each notice reserves all rights and grants none of the rights of the MIT License (ZFL-03)', () => {
  it('[ZFL-01] every package under ze-factory says UNLICENSED and private (valid)', () => {
    const folders = projectFolders();
    expect(folders.length).toBeGreaterThanOrEqual(30);
    const problems = folders.flatMap((folder) =>
      licenseProblems(
        folder,
        readFileSync(path.join(ZE_FACTORY_ROOT, folder, 'package.json'), 'utf8'),
      ),
    );
    expect(problems).toStrictEqual([]);
  });

  it('[ZFL-02] a manifest with the MIT license, with no license, that is public or that is not JSON is a problem (invalid, exceptional)', () => {
    const good = JSON.stringify({ license: 'UNLICENSED', private: true });
    expect(licenseProblems('apps/x', good)).toStrictEqual([]);
    expect(
      licenseProblems('apps/x', JSON.stringify({ license: 'MIT', private: true })),
    ).toStrictEqual(['ze-factory/apps/x: the license is not UNLICENSED']);
    expect(licenseProblems('apps/x', JSON.stringify({ private: true }))).toStrictEqual([
      'ze-factory/apps/x: the license is not UNLICENSED',
    ]);
    expect(licenseProblems('apps/x', JSON.stringify({ license: 'UNLICENSED' }))).toStrictEqual([
      'ze-factory/apps/x: the package is not private',
    ]);
    expect(licenseProblems('apps/x', '{')).toStrictEqual([
      'ze-factory/apps/x: package.json is not readable',
    ]);
  });

  it('[ZFL-03] the notices of ze-factory and ai-sdlc reserve all rights and grant none of the rights of the MIT License (valid)', () => {
    for (const notice of NOTICES) {
      const text = readFileSync(path.join(REPO_ROOT, notice), 'utf8');
      expect(text).toContain('All rights reserved.');
      expect(text).toContain('No permission is granted to use, copy, modify');
      expect(text).not.toContain('Permission is hereby granted');
    }
  });
});
