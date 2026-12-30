import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { parseJson, readText, runCommand } from '@better-effect/tools-io/script-io';
import { field } from '../api-report-settings.ts';
import { listPublishable } from '../pack-offline.ts';
import { checkPackages } from '../../../packages/tools/package-check/src/index.ts';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGES_ROOT = path.join(REPOSITORY_ROOT, 'packages');
const KERNEL = '@better-effect/kernel';
const KERNEL_MANIFEST = 'packages/kernel/package.json';
const INTERNAL_SENTENCE = 'Internal to better-effect. Import from `@better-effect/core`.';
const PACK_TIMEOUT_MS = 120_000;

const packFolders: string[] = [];

async function fileText(relative: string): Promise<string> {
  return assertOk(await readText(path.join(REPOSITORY_ROOT, relative), relative));
}

async function jsonOf(text: string, label: string): Promise<unknown> {
  return assertOk(await parseJson(text, label));
}

async function jsonFile(relative: string): Promise<unknown> {
  return jsonOf(await fileText(relative), relative);
}

async function packedManifestOfCore(): Promise<unknown> {
  const folder = mkdtempSync(path.join(tmpdir(), 'kernel-publish-'));
  packFolders.push(folder);
  const cwd = path.join(PACKAGES_ROOT, 'core');
  assertOk(await runCommand('pnpm', ['pack', '--pack-destination', folder], { cwd }));
  const tarballs = readdirSync(folder);
  expect(tarballs).toHaveLength(1);
  const tarArgs = ['-xzOf', path.join(folder, ...tarballs), 'package/package.json'];
  return jsonOf(assertOk(await runCommand('tar', tarArgs, {})), 'the packed core manifest');
}

describe('publishing the kernel', () => {
  afterEach(() => {
    for (const folder of packFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it('[KP-1] the kernel manifest is public and says that the package is internal (valid)', async () => {
    const manifest = await jsonFile(KERNEL_MANIFEST);
    expect([field(manifest, 'private'), field(manifest, 'description')]).toStrictEqual([
      undefined,
      INTERNAL_SENTENCE,
    ]);
  });

  it('[KP-2] the kernel README opens with the same sentence and never says unpublished (valid)', async () => {
    const readme = await fileText('packages/kernel/README.md');
    expect(readme.split('\n\n').slice(0, 2)).toStrictEqual([`# ${KERNEL}`, INTERNAL_SENTENCE]);
    expect(readme).not.toMatch(/not published/u);
  });

  it('[KP-3] the kernel is packed and passes the package check (valid)', () => {
    const publishable = listPublishable(PACKAGES_ROOT).map(({ name }) => name);
    const { checked, findings } = assertOk(checkPackages(PACKAGES_ROOT));
    expect(publishable).toContain(KERNEL);
    expect(checked).toContain(KERNEL);
    expect(findings.filter(({ packageName }) => packageName === KERNEL)).toStrictEqual([]);
  });

  it(
    '[KP-4] [regression] a packed core depends on the released kernel version (valid)',
    async () => {
      const packed = await packedManifestOfCore();
      const version = field(await jsonFile(KERNEL_MANIFEST), 'version');
      const release = await jsonFile('.changeset/config.json');
      expect(version).toStrictEqual(expect.any(String));
      expect(field(field(packed, 'dependencies'), KERNEL)).toBe(`^${String(version)}`);
      expect(field(release, 'fixed')).toStrictEqual([['@better-effect/*']]);
    },
    PACK_TIMEOUT_MS,
  );
});
