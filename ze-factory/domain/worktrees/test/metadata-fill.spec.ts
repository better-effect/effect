import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError, valueOp } from '@better-effect/zf-model';
import type { Ran } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { describe, expect, it } from '@rstest/core';
import { fillManifest, fillMetadata, metadataMissing } from '../src/metadata-fill.ts';

const FOLDER = '/private/metadata-fill';
const CODE = 'ERR_PNPM_NO_OFFLINE_META';

function entry(name: string): string {
  return `  ${name}:\n    resolution: {integrity: sha512-x}\n\n`;
}

function lockOf(...names: readonly string[]): string {
  return `---\nlockfileVersion: '9.0'\n\npackages:\n\n${names.map(entry).join('')}`;
}

const MAIN_LOCK = `${lockOf("'@pnpm/exe@12.6.0'")}${lockOf('pako@2.1.0', "'@scope/name@1.0.0'")}`;

function ranWith(code: number, stdout: string, stderr = ''): Ran {
  return { kind: 'ran', output: { code, stdout, stderr } };
}

interface Filled {
  readonly value: boolean;
  readonly folders: readonly string[];
  readonly refs: readonly (readonly string[])[];
}

async function filled(script: {
  readonly lock?: string | undefined;
  readonly failRead?: boolean;
  readonly files?: ReturnType<typeof memoryFolder>;
  readonly ran?: Ran | undefined;
  readonly onRun?: () => void;
}): Promise<Filled> {
  const folders: string[] = [];
  const refs: (readonly string[])[] = [];
  const git = {
    showFile: (ref: string, path: string): Op<string | undefined, GitError> => {
      refs.push([ref, path]);
      return async () =>
        Promise.resolve(
          script.failRead === true
            ? err(new GitError({ message: 'boom', args: [], stderr: '' }))
            : ok(script.lock),
        );
    },
  };
  const value = valueOf(
    await run(
      fillMetadata({
        git,
        files: script.files ?? memoryFolder(),
        privateDir: '/private',
        run: (folder) => {
          folders.push(folder);
          script.onRun?.();
          return valueOp('ran' in script ? script.ran : ranWith(0, ''));
        },
      }),
    ),
  );
  return { value, folders, refs };
}

describe('fill of the metadata store', () => {
  it('[MDF-01] only a failed command that names the code lacks metadata', () => {
    const answers = [
      ranWith(1, `Error: ${CODE} no metadata`),
      ranWith(1, '', `Error: ${CODE}`),
      ranWith(0, CODE),
      ranWith(1, 'Error: ERR_PNPM_FETCH_404'),
      { kind: 'error', text: CODE } satisfies Ran,
    ].map((ran) => metadataMissing(ran));
    expect(answers).toStrictEqual([true, true, false, false, false]);
  });

  it('[MDF-03] the manifest holds registry packages with an exact version, and no file package', () => {
    const text = fillManifest([
      'pako@2.1.0',
      'local@file:vendor/local',
      '@scope/name@1.0.0',
      'remote@https://example.com/remote.tgz',
      'left-pad@1.3.0-beta.1',
    ]);
    expect(JSON.parse(text)).toHaveProperty('optionalDependencies', {
      p0: 'npm:pako@2.1.0',
      p1: 'npm:@scope/name@1.0.0',
      p2: 'npm:left-pad@1.3.0-beta.1',
    });
  });

  it('[MDF-05] the fill takes the last document of the lockfile of main, and runs once in a fresh folder', async () => {
    const files = memoryFolder({ [`${FOLDER}/pnpm-lock.yaml`]: 'old' });
    const seen: Record<string, string>[] = [];
    const out = await filled({
      lock: MAIN_LOCK,
      files,
      onRun: () => {
        seen.push(Object.fromEntries(files.texts));
      },
    });
    expect(out).toStrictEqual({
      value: true,
      folders: [FOLDER],
      refs: [['origin/main', 'pnpm-lock.yaml']],
    });
    expect(Object.keys(seen[0] ?? {}).toSorted()).toStrictEqual([
      `${FOLDER}/package.json`,
      `${FOLDER}/pnpm-workspace.yaml`,
    ]);
    expect(seen[0]?.[`${FOLDER}/pnpm-workspace.yaml`]).toBe('autoInstallPeers: false\n');
    expect(JSON.parse(seen[0]?.[`${FOLDER}/package.json`] ?? '{}')).toHaveProperty(
      'optionalDependencies',
      { p0: 'npm:pako@2.1.0', p1: 'npm:@scope/name@1.0.0' },
    );
  });

  it('[MDF-06] a lockfile or a folder that fails runs no command, and a failed command is no fill', async () => {
    const unwritable = memoryFolder();
    unwritable.failNext('writeText');
    const stopped = [
      await filled({ lock: undefined }),
      await filled({ lock: '  packages:\n' }),
      await filled({ lock: lockOf() }),
      await filled({ lock: MAIN_LOCK, failRead: true }),
      await filled({ lock: MAIN_LOCK, files: unwritable }),
    ].map((out) => [out.value, out.folders]);
    expect(stopped).toStrictEqual([
      [false, []],
      [false, []],
      [false, []],
      [false, []],
      [false, []],
    ]);
    const failed = [
      await filled({ lock: MAIN_LOCK, ran: ranWith(1, '') }),
      await filled({ lock: MAIN_LOCK, ran: undefined }),
    ].map((out) => [out.value, out.folders]);
    expect(failed).toStrictEqual([
      [false, [FOLDER]],
      [false, [FOLDER]],
    ]);
  });
});
