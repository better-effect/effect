import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, symlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { causeOf, panic, run } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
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
type BridgeNameRole = keyof (typeof STAND_IN_NAMES)[3];
const bridgeNameRoles: readonly BridgeNameRole[] = [
  'callback',
  'succeed',
  'fail',
  'die',
  'interrupt',
  'runPromiseExit',
  'exitReader',
  'failReader',
  'dieReader',
  'interruptReader',
];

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

  it('[EBR-03] the major texts differ only in the public name table', async () => {
    const three = await generate(3);
    const four = await generate(4);
    const textThree = await readFileText(three.dir, DEFAULT_BRIDGE_FILE);
    const textFour = await readFileText(four.dir, DEFAULT_BRIDGE_FILE);
    const namesThree = STAND_IN_NAMES[3];
    const namesFour = STAND_IN_NAMES[4];

    expect(namesThree).toStrictEqual({
      callback: 'async',
      succeed: 'succeed',
      fail: 'fail',
      die: 'die',
      interrupt: 'interrupt',
      runPromiseExit: 'runPromiseExit',
      exitReader: 'isSuccess',
      failReader: 'failures',
      dieReader: 'defects',
      interruptReader: 'isInterrupted',
    });
    expect(namesFour).toStrictEqual({
      callback: 'callback',
      succeed: 'succeed',
      fail: 'fail',
      die: 'die',
      interrupt: 'interrupt',
      runPromiseExit: 'runPromiseExit',
      exitReader: 'match',
      failReader: 'isFailReason',
      dieReader: 'isDieReason',
      interruptReader: 'isInterruptReason',
    });
    for (const role of bridgeNameRoles) {
      const threeName = namesThree[role];
      const fourName = namesFour[role];
      const namespace = namespaceFor(role);
      expect(textThree.match(new RegExp(`\\b${namespace}\\.${threeName}\\b`, 'g'))).toHaveLength(1);
      expect(textFour.match(new RegExp(`\\b${namespace}\\.${fourName}\\b`, 'g'))).toHaveLength(1);
    }
    const tableThree = splitNameTable(textThree, namesThree);
    const tableFour = splitNameTable(textFour, namesFour);
    for (const [table, names] of [
      [tableThree, namesThree],
      [tableFour, namesFour],
    ] as const) {
      const tokens = nameTokens(names);
      for (const chunk of table.removed) {
        expect(tokensIn(chunk[0] ?? '', tokens)).toHaveLength(1);
      }
      expect(
        table.removed.flatMap((chunk) => tokensIn(chunk.join('\n'), tokens)).toSorted(),
      ).toStrictEqual(tokens.toSorted());
    }
    expect(tableThree.rest).toBe(tableFour.rest);
  });

  it('[EBR-04] unsupported majors fail before any file is written', async () => {
    for (const major of [2, 5, 3.5, Number.NaN, '3'] as const) {
      const dir = await makeProject({});
      const project = await projectInfo(dir);
      const request: BridgeRequest = { major: typeof major === 'number' ? major : 3 };
      if (typeof major === 'string') Object.defineProperty(request, 'major', { value: major });
      const result = await run(generateBridge(project, request, realPorts));
      expect(result.kind).toBe('defect');
      if (result.kind === 'defect') {
        expect(result.defect).toBeInstanceOf(BridgeMajorError);
        if (result.defect instanceof BridgeMajorError) {
          expect(result.defect.message).toBe(
            `supported majors are 3 and 4; received ${String(major)}`,
          );
        }
      }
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

  it('[EBR-06] [regression] the default file is written once', async () => {
    const { dir, result } = await generate(3);
    expect(result).toStrictEqual({ major: 3, path: DEFAULT_BRIDGE_FILE, status: 'written' });
    const project = await projectInfo(dir, { importStyle: 'packages', extension: '.ts' });
    const repeated = await run(generateBridge(project, { major: 3 }, realPorts));
    if (repeated.kind !== 'ok') panic(causeOf(repeated));
    expect(repeated.value).toStrictEqual({ ...result, status: 'present' });
  });

  it('[EBR-07] a relative custom file is used', async () => {
    const { dir, result } = await generate(4, 'src/custom/bridge.ts');
    expect(result).toStrictEqual({ major: 4, path: 'src/custom/bridge.ts', status: 'written' });
    expect(await readFileText(dir, 'src/custom/bridge.ts')).toContain('effectFromOp');
  });

  it('[EBR-08] invalid or escaping file names fail without writing', async () => {
    for (const file of [
      (dir: string) => join(dir, '..', `${basename(dir)}-absolute.ts`),
      (dir: string) => `../${basename(dir)}-parent.ts`,
      (dir: string) => `../../${basename(dir)}-ancestor.ts`,
      () => 3,
      () => null,
    ] as const) {
      const dir = await makeProject({});
      const request: BridgeRequest = { major: 3 };
      const requestedFile = file(dir);
      Object.defineProperty(request, 'file', { value: requestedFile });
      const result = await run(generateBridge(await projectInfo(dir), request, realPorts));
      expect(result.kind).toBe('defect');
      if (result.kind === 'defect') expect(result.defect).toBeInstanceOf(BridgeFileError);
      await expect(lstat(join(dir, DEFAULT_BRIDGE_FILE))).rejects.toThrow();
      if (typeof requestedFile === 'string') {
        const rejectedPath = requestedFile.startsWith('/')
          ? requestedFile
          : resolve(dir, requestedFile);
        await expect(lstat(rejectedPath)).rejects.toThrow();
      }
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

  it('[EBR-10] [regression] generated text marks user code and contains the limits and deprecation line', async () => {
    const { dir } = await generate(3);
    const text = await readFileText(dir, DEFAULT_BRIDGE_FILE);
    const [header] = text.split('\n\n', 1);
    expect(header).toContain('delete it when the last file that needs it is migrated.');
    expect(text).toContain('user code');
    expect(
      text.match(
        /@deprecated kept for Effect behaviour; remove when no longer needed \(compat: effect-bridge\)/g,
      ),
    ).toHaveLength(2);
    expect(text).toMatch(/per[- ]fiber/i);
    expect(text).toMatch(/finalizer|resource/i);
    expect(text).toMatch(/opened/i);
    expect(text).toMatch(/OpenTelemetry/i);
    expect(text).toMatch(/span/i);
    expect(text).not.toContain('process.cwd()');
    expect(text).not.toContain('/Users/');
    expect(text).not.toContain('better-effect/effect');
  });

  it('[EBR-11] generated imports use only effect and the selected core package', async () => {
    for (const style of ['packages', 'kit'] as const) {
      const { dir } = await generate(3, undefined, style);
      const text = await readFileText(dir, DEFAULT_BRIDGE_FILE);
      const imports = [...text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)]
        .map((match) => match[1])
        .filter((specifier): specifier is string => specifier !== undefined);
      expect(imports.toSorted((left, right) => left.localeCompare(right))).toStrictEqual(
        [
          'effect',
          style === 'packages' ? '@better-effect/core' : '@better-effect/kit/core',
        ].toSorted((left, right) => left.localeCompare(right)),
      );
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
    expect(Object.keys(TEMPLATES).some((name) => name.includes('bridge'))).toBe(false);
  });

  it('[EBR-13] [regression] the package entry and API report do not expose the bridge', async () => {
    const index = await readFile(join(PACKAGES_DIR, 'cli', 'src', 'index.ts'), 'utf8');
    const reportPath = join(PACKAGES_DIR, 'cli', 'etc', 'cli.api.md');
    const report = existsSync(reportPath) ? await readFile(reportPath, 'utf8') : '';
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

function nameTokens(names: (typeof STAND_IN_NAMES)[3 | 4]): string[] {
  return bridgeNameRoles.map((role) => `${namespaceFor(role)}.${names[role]}`);
}

function tokensIn(text: string, tokens: readonly string[]): string[] {
  return tokens.filter((token) =>
    new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text),
  );
}

function bracketDepth(line: string): number {
  let depth = 0;
  for (const character of line) {
    if ('([{'.includes(character)) depth += 1;
    if (')]}'.includes(character)) depth -= 1;
  }
  return depth;
}

function splitNameTable(
  text: string,
  names: (typeof STAND_IN_NAMES)[3 | 4],
): { readonly rest: string; readonly removed: string[][] } {
  const tokens = nameTokens(names);
  const readerTokens = nameTokens(names).filter((token) => !token.startsWith('Effect.'));
  const lines = text.split('\n');
  const rest: string[] = [];
  const removed: string[][] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (tokensIn(line, tokens).length === 0) {
      rest.push(line);
      continue;
    }
    const chunk = [line];
    let depth = tokensIn(line, readerTokens).length === 0 ? 0 : bracketDepth(line);
    while (depth > 0 && index + 1 < lines.length) {
      index += 1;
      const next = lines[index] ?? '';
      chunk.push(next);
      depth += bracketDepth(next);
    }
    removed.push(chunk);
    rest.push('<name table>');
  }
  return { rest: rest.join('\n'), removed };
}

function namespaceFor(role: BridgeNameRole): string {
  if (role === 'exitReader') return 'Exit';
  if (role.endsWith('Reader')) return 'Cause';
  return 'Effect';
}
