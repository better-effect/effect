import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { applyMechanicalFixes, collectMechanicalFixes } from '../src/check/fix.ts';
import type { AppliedFixes, FixGenerator, MechanicalFixes } from '../src/check/fix.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { usePipelineTimeout } from './support/check-fix-sites.ts';
import {
  cleanupProjects,
  listDir,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

usePipelineTimeout();

const folders: string[] = [];

afterAll(async () => {
  await cleanupProjects();
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
  );
});

const FILE = 'test/a.spec.ts';
const ORIGINAL = 'export {};\n';
const CHANGED = 'export const changed = 1;\n';
const NEW = 'test/airlocks/new.ts';
const MADE = 'export const made = 1;\n';

async function project(): Promise<string> {
  return makeProject({ [FILE]: ORIGINAL });
}

async function outsideFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'be-cli-outside-'));
  folders.push(folder);
  return folder;
}

function writing(edits: readonly (readonly [string, string])[]): FixGenerator {
  return {
    id: 'make',
    generate: async ({ read }) => {
      for (const [file] of edits) await read(file);
      return edits.map(([file, text]) => ({ file, text }));
    },
  };
}

async function collect(
  dir: string,
  generator: FixGenerator,
  ports: Ports = realPorts,
): Promise<MechanicalFixes> {
  return valueOfOp(collectMechanicalFixes(dir, ports, [generator], []));
}

async function apply(dir: string, fixes: MechanicalFixes, ports: Ports): Promise<AppliedFixes> {
  return valueOfOp(applyMechanicalFixes(dir, ports, fixes));
}

async function fix(
  dir: string,
  edits: readonly (readonly [string, string])[],
  ports: Ports = realPorts,
): Promise<AppliedFixes> {
  return apply(dir, await collect(dir, writing(edits), ports), ports);
}

const withFs = (fs: Fs): Ports => ({ ...realPorts, fs });

const refusal = (fragment: string): object => {
  const message: unknown = expect.stringContaining(fragment);
  return { name: 'CheckFixError', message };
};

const refuseRead = (): unknown => JSON.parse('this read is refused');

const BOTH: readonly (readonly [string, string])[] = [
  [FILE, CHANGED],
  [NEW, MADE],
];

async function assertNothingWritten(dir: string): Promise<void> {
  await expect(readFileText(dir, FILE)).resolves.toBe(ORIGINAL);
  await expect(listDir(dir, 'test')).resolves.toEqual(['a.spec.ts']);
}

const MEMBERS = ['realpath', 'entryExists', 'createDir'] as const;

describe('check --fix writes a new file in a new folder', () => {
  it('[CFD-01] creates one missing folder and writes the file', async () => {
    const dir = await project();
    const applied = await fix(dir, [[NEW, MADE]]);
    expect(applied).toEqual({ written: true, lines: [`fixed: ${NEW} (make)`] });
    await expect(readFileText(dir, NEW)).resolves.toBe(MADE);
  });

  it('[CFD-02] refuses two missing folder levels and names the missing folder', async () => {
    const dir = await project();
    await expect(
      fix(dir, [
        [FILE, CHANGED],
        ['test/deep/airlocks/new.ts', MADE],
      ]),
    ).rejects.toMatchObject(refusal('test/deep'));
    await assertNothingWritten(dir);
  });

  it('[CFD-03] refuses a missing folder below a link that leaves the project', async () => {
    const dir = await project();
    const outside = await outsideFolder();
    await symlink(outside, join(dir, 'test', 'out'));
    await expect(fix(dir, [['test/out/airlocks/new.ts', MADE]])).rejects.toMatchObject(
      refusal('resolves outside the project'),
    );
    await expect(listDir(outside, '.')).resolves.toEqual([]);
  });

  it('[CFD-04] refuses a dangling link in the place of the folder', async () => {
    const dir = await project();
    const outside = await outsideFolder();
    await symlink(join(outside, 'missing'), join(dir, 'test', 'airlocks'));
    await expect(fix(dir, [[NEW, MADE]])).rejects.toMatchObject(refusal('airlocks'));
    await expect(listDir(outside, '.')).resolves.toEqual([]);
  });

  it('[CFD-05] refuses a port without createDir before any write', async () => {
    const dir = await project();
    await expect(fix(dir, BOTH, withFs({ ...nodeFs, createDir: undefined }))).rejects.toMatchObject(
      refusal('createDir'),
    );
    await assertNothingWritten(dir);
  });

  it('[CFD-06] [regression] writes a new file in a folder that exists', async () => {
    const dir = await project();
    const applied = await fix(dir, [['test/new.ts', MADE]]);
    expect(applied).toEqual({ written: true, lines: ['fixed: test/new.ts (make)'] });
    await expect(readFileText(dir, 'test/new.ts')).resolves.toBe(MADE);
  });

  const trapped = (): Ports => withFs(new Proxy<Fs>(nodeFs, { get: refuseRead }));

  it('[CFD-07] stops the collection when the file system port is a trap', async () => {
    const dir = await project();
    await expect(collect(dir, writing(BOTH), trapped())).rejects.toMatchObject({
      name: 'CheckFixError',
    });
    await assertNothingWritten(dir);
  });

  it('[CFD-07] stops the write when the file system port is a trap', async () => {
    const dir = await project();
    const fixes = await collect(dir, writing([[FILE, CHANGED]]));
    await expect(apply(dir, fixes, trapped())).rejects.toMatchObject({ name: 'CheckFixError' });
    await assertNothingWritten(dir);
  });

  for (const member of MEMBERS) {
    it(`[CFD-08] names ${member} when its read throws`, async () => {
      const dir = await project();
      const fs = Object.defineProperty<Fs>({ ...nodeFs }, member, { get: refuseRead });
      await expect(fix(dir, BOTH, withFs(fs))).rejects.toMatchObject(refusal(member));
      await assertNothingWritten(dir);
    });

    it(`[CFD-08] names ${member} when it is no function`, async () => {
      const dir = await project();
      const fs = Object.defineProperty<Fs>({ ...nodeFs }, member, { value: 'no function' });
      await expect(fix(dir, BOTH, withFs(fs))).rejects.toMatchObject(refusal(member));
      await assertNothingWritten(dir);
    });
  }

  const SECOND_METHODS = [
    ['realpath', async (path: string): Promise<string> => Promise.resolve(path)],
    ['createDir', async (): Promise<boolean> => Promise.resolve(false)],
  ] as const;

  for (const [member, second] of SECOND_METHODS) {
    it(`[CFD-09] calls only the first ${member} that it read`, async () => {
      const dir = await project();
      const edits: readonly (readonly [string, string])[] = [
        [NEW, MADE],
        ['test/other/new.ts', MADE],
      ];
      const fixes = await collect(dir, writing(edits));
      const later: string[] = [];
      let reads = 0;
      const replaced = async (path: string): Promise<unknown> => {
        later.push(path);
        return second(path);
      };
      const fs = Object.defineProperty<Fs>({ ...nodeFs }, member, {
        get: () => {
          reads += 1;
          return reads === 1 ? nodeFs[member] : replaced;
        },
      });
      const applied = await apply(dir, fixes, withFs(fs));
      expect(applied.written).toBe(true);
      expect(later).toEqual([]);
      await expect(readFileText(dir, NEW)).resolves.toBe(MADE);
      await expect(readFileText(dir, 'test/other/new.ts')).resolves.toBe(MADE);
    });
  }

  it('[CFD-10] refuses a link that appears in the place of the new folder', async () => {
    const dir = await project();
    const outside = await outsideFolder();
    const createDir = async (path: string): Promise<boolean> => {
      await symlink(outside, path);
      return true;
    };
    await expect(fix(dir, [[NEW, MADE]], withFs({ ...nodeFs, createDir }))).rejects.toMatchObject(
      refusal('test/airlocks'),
    );
    await expect(listDir(outside, '.')).resolves.toEqual([]);
  });

  it('[CFD-11] [regression] writes edits without an importer in path order', async () => {
    const dir = await makeProject({ [FILE]: ORIGINAL, 'test/b.spec.ts': ORIGINAL });
    const written: string[] = [];
    const rename = async (from: string, to: string): Promise<void> => {
      written.push(to.slice(to.lastIndexOf('/') + 1));
      return nodeFs.rename(from, to);
    };
    const applied = await fix(
      dir,
      [
        ['test/b.spec.ts', CHANGED],
        [FILE, CHANGED],
      ],
      withFs({ ...nodeFs, rename }),
    );
    expect(written).toEqual(['a.spec.ts', 'b.spec.ts']);
    expect(applied).toEqual({
      written: true,
      lines: [`fixed: ${FILE} (make)`, 'fixed: test/b.spec.ts (make)'],
    });
  });
});
