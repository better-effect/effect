import { lstat, mkdir, readFile, readdir, symlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { causeOf, panic, run } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  bridgeMajorOf,
  BridgeFileError,
  BridgeMajorError,
  DEFAULT_BRIDGE_FILE,
  generateBridge,
} from '../src/bridge.ts';
import type { BridgeRequest } from '../src/bridge.ts';
import { TEMPLATES } from '../src/generate.ts';
import {
  cleanupProjects,
  PACKAGES_DIR,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { STAND_IN_NAMES } from './support/old-effect-stand-in.ts';

const root = resolve(PACKAGES_DIR, '..');

afterAll(cleanupProjects);

async function generate(
  major: number,
  file?: string,
  importStyle: 'packages' | 'kit' = 'packages',
) {
  const dir = await makeProject({ 'package.json': '{"dependencies":{"effect":"^3.10.0"}}' });
  const project = await projectInfo(dir, { importStyle, extension: '.ts' });
  const request = file === undefined ? { major } : { major, file };
  const generated = await run(generateBridge(project, request, realPorts));
  if (generated.kind !== 'ok') panic(causeOf(generated));
  return { dir, result: generated.value };
}

describe('cli/effect-bridge-generate', () => {
  it('[EBR-01] effect major three selects its bridge text', async () => {
    const { dir, result } = await generate(3);
    expect(result).toStrictEqual({ major: 3, path: DEFAULT_BRIDGE_FILE, status: 'written' });
    expect(await readFileText(dir, DEFAULT_BRIDGE_FILE)).toContain('Effect.async');
  });

  it('[EBR-02] an effect four prerelease selects the major four text', async () => {
    const { dir, result } = await generate(4);
    expect(result.major).toBe(4);
    expect(await readFileText(dir, DEFAULT_BRIDGE_FILE)).toContain('Effect.callback');
    expect(STAND_IN_NAMES[4].callback).toBe('callback');
  });

  it('[EBR-03] [regression] the major texts differ only in the public name table', () => {
    const three = Object.values(STAND_IN_NAMES[3]);
    const four = Object.values(STAND_IN_NAMES[4]);
    expect(three).not.toStrictEqual(four);
    expect(STAND_IN_NAMES[3].runPromiseExit).toBe(STAND_IN_NAMES[4].runPromiseExit);
  });

  it('[EBR-04] unsupported majors fail before any file is written', async () => {
    for (const major of [2, 5, 3.5, Number.NaN, '3'] as const) {
      const dir = await makeProject({});
      const project = await projectInfo(dir);
      const request: BridgeRequest = { major: typeof major === 'number' ? major : 3 };
      if (typeof major === 'string') Object.defineProperty(request, 'major', { value: major });
      const result = await run(generateBridge(project, request, realPorts));
      expect(result.kind).toBe('defect');
      if (result.kind === 'defect') expect(result.defect).toBeInstanceOf(BridgeMajorError);
      await expect(lstat(join(dir, DEFAULT_BRIDGE_FILE))).rejects.toThrow();
    }
  });

  it('[EBR-05] bridgeMajorOf reads dependency fields in order and ignores missing or nonnumeric entries', () => {
    const reads: string[] = [];
    const manifest = Object.fromEntries(
      ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].map(
        (field) => [
          field,
          {
            get effect() {
              reads.push(field);
              return field === 'peerDependencies' ? '^4.0.0' : undefined;
            },
          },
        ],
      ),
    );
    expect(bridgeMajorOf(manifest)).toBe(4);
    expect(reads).toStrictEqual(['dependencies', 'devDependencies', 'peerDependencies']);
    expect(bridgeMajorOf({ dependencies: { effect: 'workspace:*' } })).toBeUndefined();
    expect(bridgeMajorOf({ dependencies: { effect: 'latest' } })).toBeUndefined();
    expect(bridgeMajorOf({})).toBeUndefined();
  });

  it('[EBR-06] the default file is written once', async () => {
    const { result } = await generate(3);
    expect(result).toStrictEqual({ major: 3, path: DEFAULT_BRIDGE_FILE, status: 'written' });
  });

  it('[EBR-07] a relative custom file is used', async () => {
    const { dir, result } = await generate(4, 'src/custom/bridge.ts');
    expect(result).toStrictEqual({ major: 4, path: 'src/custom/bridge.ts', status: 'written' });
    expect(await readFileText(dir, 'src/custom/bridge.ts')).toContain('effectFromOp');
  });

  it('[EBR-08] invalid or escaping file names fail without writing', async () => {
    for (const file of ['/tmp/bridge.ts', '../bridge.ts', '../../outside.ts', 3, null] as const) {
      const dir = await makeProject({});
      const request: BridgeRequest = { major: 3 };
      Object.defineProperty(request, 'file', { value: file });
      const result = await run(generateBridge(await projectInfo(dir), request, realPorts));
      expect(result.kind).toBe('defect');
      if (result.kind === 'defect') expect(result.defect).toBeInstanceOf(BridgeFileError);
      await expect(lstat(join(dir, DEFAULT_BRIDGE_FILE))).rejects.toThrow();
    }
  });

  it('[EBR-09] an existing file stays unchanged for both majors', async () => {
    for (const major of [3, 4] as const) {
      const dir = await makeProject({ [DEFAULT_BRIDGE_FILE]: 'keep these bytes\n' });
      const generated = await run(generateBridge(await projectInfo(dir), { major }, realPorts));
      if (generated.kind !== 'ok') panic(causeOf(generated));
      const result = generated.value;
      expect(result.status).toBe('present');
      expect(await readFileText(dir, DEFAULT_BRIDGE_FILE)).toBe('keep these bytes\n');
    }
  });

  it('[EBR-10] generated text marks user code and contains the limits and deprecation line', async () => {
    const { dir } = await generate(3);
    const text = await readFileText(dir, DEFAULT_BRIDGE_FILE);
    expect(text).toContain('user code');
    expect(
      text.match(
        /@deprecated kept for Effect behaviour; remove when no longer needed \(compat: effect-bridge\)/g,
      ),
    ).toHaveLength(2);
    expect(text).toContain('process state');
    expect(text).not.toContain('process.cwd()');
    expect(text).not.toContain('/Users/');
    expect(text).not.toContain('better-effect/effect');
  });

  it('[EBR-11] generated imports use only effect and the selected core package', async () => {
    for (const style of ['packages', 'kit'] as const) {
      const { dir } = await generate(3, undefined, style);
      const text = await readFileText(dir, DEFAULT_BRIDGE_FILE);
      expect(text).toContain("from 'effect'");
      expect(text).toContain(
        style === 'packages' ? "from '@better-effect/core'" : "from '@better-effect/kit'",
      );
      expect(text).not.toMatch(/from ['"]\.{1,2}\//);
    }
  });

  it('[EBR-12] [regression] workspace manifests and template ids keep the compatibility guard', async () => {
    const packages = await readdir(join(root, 'packages'), {
      recursive: true,
      withFileTypes: true,
    });
    const manifests = await Promise.all(
      packages
        .filter(
          (entry) =>
            entry.isFile() &&
            entry.name === 'package.json' &&
            dirname(entry.parentPath) === join(root, 'packages'),
        )
        .map(async (entry) => {
          const parsed: unknown = JSON.parse(
            await readFile(join(entry.parentPath, entry.name), 'utf8'),
          );
          return parsed;
        }),
    );
    for (const manifest of manifests) {
      if (!isRecord(manifest)) continue;
      for (const field of [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ] as const) {
        const dependencies = manifest[field];
        if (typeof dependencies !== 'object' || dependencies === null) continue;
        expect(Object.keys(dependencies)).not.toContain('effect');
        expect(Object.keys(dependencies).some((name) => name.startsWith('@effect/'))).toBe(false);
      }
    }
    expect(Object.keys(TEMPLATES)).toHaveLength(15);
    expect(Object.keys(TEMPLATES).some((name) => name.includes('bridge'))).toBe(false);
  });

  it('[EBR-13] the package entry and API report do not expose the bridge', async () => {
    const index = await readFile(join(PACKAGES_DIR, 'src', 'index.ts'), 'utf8');
    const report = await readFile(join(PACKAGES_DIR, 'etc', 'cli.api.md'), 'utf8');
    expect(index).not.toMatch(/Bridge|effectFromOp/);
    expect(report).not.toMatch(/Bridge|effectFromOp/);
  });

  it('[EBR-51] a symlinked destination cannot write outside the project', async () => {
    const dir = await makeProject({});
    const outside = await makeProject({});
    await mkdir(join(dir, 'src'), { recursive: true });
    await symlink(outside, join(dir, 'src', 'migrated'));
    const result = await run(generateBridge(await projectInfo(dir), { major: 3 }, realPorts));
    expect(result.kind).toBe('defect');
    if (result.kind === 'defect') expect(result.defect).toBeInstanceOf(BridgeFileError);
    await expect(lstat(join(outside, DEFAULT_BRIDGE_FILE))).rejects.toThrow();
  });
});

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
