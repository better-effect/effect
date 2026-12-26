import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ZOD_RANGE } from '../../../../cli/src/deps-types.ts';
import { planDependencies } from '../../../../cli/src/deps.ts';
import { hasFields, isStringMap, readJson } from '../../../../cli/test/support/json-read.ts';
import { cleanupProjects, makeProject, projectInfo } from '../../../../cli/test/support/project.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const MANIFEST = 'packages/schema/package.json';
const CARET = /^\^(\d+)\.(\d+)\.(\d+)$/;

const schema = readJson(
  readFileSync(path.join(REPOSITORY_ROOT, MANIFEST), 'utf8'),
  hasFields({ devDependencies: isStringMap, peerDependencies: isStringMap }),
  MANIFEST,
);
const tested = schema.devDependencies['zod'] ?? 'missing';
const peer = schema.peerDependencies['zod'] ?? 'missing';

function caretParts(range: string): readonly [number, number, number] | undefined {
  const match = CARET.exec(range);
  return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function staysInside(range: string, peerRange: string): boolean {
  const inner = caretParts(range);
  const outer = caretParts(peerRange);
  if (inner === undefined || outer === undefined) return false;
  const [major, minor, patch] = inner;
  const [peerMajor, peerMinor, peerPatch] = outer;
  if (major !== peerMajor || major === 0) return false;
  return minor > peerMinor || (minor === peerMinor && patch >= peerPatch);
}

afterAll(cleanupProjects);

describe('zod-range-repo', () => {
  it('[ZRG-01] [regression] ZOD_RANGE is the caret of the zod version that the schema package tests', () => {
    expect(ZOD_RANGE).toBe(`^${tested}`);
  });

  it('[ZRG-02] [regression] ZOD_RANGE stays inside the zod peer range of the schema package', () => {
    expect(staysInside(ZOD_RANGE, peer)).toBe(true);
  });

  it('[ZRG-03] [regression] the comparison accepts the floor and refuses each near miss', () => {
    const pairs: readonly (readonly [string, string])[] = [
      ['^4.1.2', '^4.1.2'],
      ['^4.0.9', '^4.1.2'],
      ['^4.1.1', '^4.1.2'],
      ['^5.1.2', '^4.1.2'],
      ['^4.1.2', '>=4.1.2'],
    ];
    expect(pairs.map(([range, peerRange]) => staysInside(range, peerRange))).toStrictEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('[ZRG-04] the note for an old zod holds the peer range that the schema manifest states', async () => {
    const manifest = JSON.stringify({ name: 'worker', dependencies: { zod: '^3.25.0' } });
    const project = await projectInfo(await makeProject({ 'package.json': manifest }));
    const used = [{ specifier: 'zod/mini', production: true }];
    const plan = planDependencies(project, used, { kind: 'registry' }, { install: false });
    expect(plan.notes).toStrictEqual([
      `deps: zod ^3.25.0 is kept, but the migrated schemas need zod ${peer} (the peer range of \`@better-effect/schema\`); upgrade zod`,
    ]);
  });
});
