import { mkdir, readFile, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { Template } from '../src/generate.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  PACKAGES_DIR,
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const FS_ID = 'airlocks/fs.ts';
const PACKAGES_STYLE = Object.freeze({ importStyle: 'packages', extension: '.ts' } as const);
const REPOSITORY_ROOT = dirname(PACKAGES_DIR);
const PAGE = 'docs/migration/file-system-airlocks.md';
const GUIDE = 'docs/migration/effect-to-better-effect.md';
const NO_TYPES = '"types":[]';
const NODE_TYPES = '"types":["node"]';
const IMPORTER = "import { readText } from '../airlocks/fs.ts';\nexport const read = readText;\n";
const RUNS_AS_ROOT = process.getuid?.() === 0;
const TIMEOUT = Object.freeze({ timeout: PIPELINE_TEST_TIMEOUT_MS });

const PROBE = String.raw`
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { airlock, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { listByPattern, readText, resolveWithin, toFsFailure } from './airlocks/fs.ts';

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

function shape(result: Result<unknown, unknown>) {
  if (result.kind === 'ok') return { kind: result.kind, value: result.value };
  if (result.kind !== 'failure') return { kind: result.kind };
  const { error } = result;
  const cause = field(error, 'cause');
  return {
    kind: result.kind,
    name: field(error, 'name'),
    method: field(error, 'method'),
    path: field(error, 'path'),
    code: field(error, 'code'),
    causeCode: field(cause, 'code'),
    transient: field(error, 'transient'),
  };
}

const base = await mkdtemp(join(tmpdir(), 'be-fs-recipe-'));
const root = join(base, 'root');
const outside = join(base, 'outside');
const sibling = join(base, 'root-sibling');
for (const folder of ['root/sub', 'root/other', 'root/denied', 'root/unlisted/open', 'outside', 'root-sibling']) {
  await mkdir(join(base, folder), { recursive: true });
}
const files = [
  'root/top.txt',
  'root/..dots',
  'root/secret.txt',
  'root/sub/a.ts',
  'root/sub/c.js',
  'root/other/d.ts',
  'root/denied/c.ts',
  'root/unlisted/open/e.ts',
  'outside/b.ts',
  'root-sibling/f.txt',
];
for (const file of files) await writeFile(join(base, file), 'hello\n');
const links = [
  ['sub/a.ts', 'root/inlink'],
  ['../outside', 'root/outlink'],
  ['../outside/b.ts', 'root/outfile'],
  ['missing-target', 'root/dangle-in'],
  ['../outside/missing', 'root/dangle-out'],
  ['loop', 'root/loop'],
] as const;
for (const [target, link] of links) await symlink(target, join(base, link));
await symlink(root, join(base, 'rootlink'));
await chmod(join(root, 'secret.txt'), 0o000);
await chmod(join(root, 'denied'), 0o000);
await chmod(join(root, 'unlisted'), 0o100);

const realRoot = await realpath(root);

async function text(path: string) {
  return shape(await run(readText(path)));
}

async function list(from: string, pattern: string) {
  const result = await run(listByPattern(from, pattern));
  return result.kind === 'ok' ? { kind: result.kind, value: [...result.value].sort() } : shape(result);
}

async function within(input: string, from: string = root) {
  const result = await run(resolveWithin(from, input));
  if (result.kind === 'ok') return { kind: result.kind, value: relative(realRoot, result.value) };
  if (result.kind !== 'failure') return { kind: result.kind };
  return {
    ...shape(result),
    keepsRoot: field(result.error, 'root') === from,
    keepsInput: field(result.error, 'input') === input,
  };
}

async function each<T>(keys: readonly string[], one: (key: string) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const key of keys) out.push(await one(key));
  return out;
}

const classified = ['ENOENT', 'EEXIST', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM', 'EBUSY'].map((code) => {
  const failure = toFsFailure('open', '/some/path')(Object.assign(new Error(code), { code }));
  return [failure.name, field(failure, 'method'), field(failure, 'path'), field(failure, 'code')];
});

const existing = await run(
  airlock({ classify: toFsFailure('mkdir', join(root, 'sub')), retryOnError: false })(() =>
    mkdir(join(root, 'sub')),
  ),
);

async function defectOf(thrown: unknown) {
  const call = airlock({ classify: toFsFailure('read', '/some/path'), retryOnError: false });
  const result = await run(
    call((): never => {
      throw thrown;
    }),
  );
  return { kind: result.kind, same: result.kind === 'defect' && result.defect === thrown };
}

const misuse = [
  await defectOf('a thrown string'),
  await defectOf({ code: 'ENOENT' }),
  await defectOf(new Error('no code')),
  await defectOf(Object.assign(new RangeError('size'), { code: 'ERR_OUT_OF_RANGE' })),
];

async function aborted(start: (signal: AbortSignal) => Promise<Result<unknown, unknown>>) {
  const before = new AbortController();
  before.abort();
  const after = new AbortController();
  const early = await start(before.signal);
  const pending = start(after.signal);
  after.abort();
  return [early.kind, (await pending).kind];
}

const output = {
  text: await text(join(root, 'top.txt')),
  textFailures: [await text(join(root, 'nope')), await text(join(root, 'sub')), await text(join(root, 'a\0b'))],
  textDenied: await text(join(root, 'secret.txt')),
  classified,
  existing: shape(existing),
  misuse,
  aborted: [
    await aborted((signal) => run(readText(join(root, 'top.txt')), {}, { signal })),
    await aborted((signal) => run(listByPattern(root, 'sub/*.ts'), {}, { signal })),
  ],
  matches: await each(
    ['sub/*.ts', '{sub,other}/*.ts', 'top.txt', 'sub/*.md', join(root, 'sub/*.ts'), join(outside, '*.ts')],
    (pattern) => list(root, pattern),
  ),
  fromRelativeRoot: await list(relative(process.cwd(), root), 'sub/*.ts'),
  empty: [
    await list(root, 'nope/*.ts'),
    await list(join(base, 'no-root'), '*.ts'),
    await list(join(root, 'top.txt'), '*.ts'),
    await list(root, 'top.txt/*.ts'),
  ],
  unreadable: [
    await list(root, 'denied/*.ts'),
    await list(root, 'denied/**'),
    await list(root, 'denied/c.ts'),
    await list(join(root, 'denied'), '*.ts'),
  ],
  underUnlisted: await list(root, 'unlisted/open/*.ts'),
  throughWildcard: await list(root, '*/*.ts'),
  inside: [
    await within('sub/a.ts'),
    await within('inlink'),
    await within('..dots'),
    await within(''),
    await within('.'),
    await within('sub/a.ts', join(base, 'rootlink')),
  ],
  outside: await each(
    ['..', '../outside/b.ts', join(outside, 'b.ts'), 'outfile', '../root-sibling/f.txt'],
    (input) => within(input),
  ),
  outsideUnresolved: await each(
    ['../missing', join(outside, 'missing'), 'outlink/missing', 'dangle-out', '../outside/b.ts/below'],
    (input) => within(input),
  ),
  insideUnresolved: await each(
    ['missing', 'dangle-in', 'top.txt/below', 'a\0b', 'loop'],
    (input) => within(input),
  ),
};

await chmod(join(root, 'secret.txt'), 0o600);
await chmod(join(root, 'denied'), 0o700);
await chmod(join(root, 'unlisted'), 0o700);
await rm(base, { recursive: true, force: true });
process.stdout.write(JSON.stringify({ ...output, root }));
`;

function fsTemplate(): Template {
  const found = Object.entries(TEMPLATES).find(([id]) => id === FS_ID);
  return found === undefined ? unreachable(`no template for ${FS_ID}`) : found[1];
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const read: unknown = Reflect.get(value, key);
  return read;
}

function containing(shape: object): unknown {
  const matcher: unknown = expect.objectContaining(shape);
  return matcher;
}

const modeIt = it.skipIf(RUNS_AS_ROOT);

async function nodeProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await writeTree(dir, { 'tsconfig.json': FIXTURE_TSCONFIG.replace(NO_TYPES, NODE_TYPES) });
  await linkWorkspace(dir, ['core']);
  await mkdir(join(dir, 'node_modules', '@types'), { recursive: true });
  const types = dirname(createRequire(import.meta.url).resolve('@types/node/package.json'));
  await symlink(types, join(dir, 'node_modules', '@types', 'node'));
  return dir;
}

async function probed(): Promise<unknown> {
  const dir = await nodeProject({ [FS_ID]: fsTemplate().text(PACKAGES_STYLE), 'probe.ts': PROBE });
  const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  const checked = await realPorts.exec.run(
    process.execPath,
    [compiler, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  expect(checked.stdout + checked.stderr).toBe('');
  const ran = await realPorts.exec.run(
    process.execPath,
    ['--conditions=@better-effect/source', 'probe.ts'],
    dir,
  );
  expect(ran.stderr).toBe('');
  const output: unknown = JSON.parse(ran.stdout);
  return output;
}

function once<T>(make: () => Promise<T>): () => Promise<T> {
  const made: Promise<T>[] = [];
  return async () => {
    const first = made[0] ?? make();
    made[0] = first;
    return await first;
  };
}

const probe = once(probed);

async function seen(key: string): Promise<unknown> {
  return field(await probe(), key);
}

const failure = (name: string, method: string, code: string): unknown =>
  containing({ kind: 'failure', name, method, code, transient: false });

const found = (...paths: readonly string[]): object => ({ kind: 'ok', value: paths });

const rejected = Object.freeze({
  kind: 'failure',
  name: 'PathOutsideRoot',
  transient: false,
  keepsRoot: true,
  keepsInput: true,
});

const pageProse = async (): Promise<string> => {
  const page = await readFile(join(REPOSITORY_ROOT, PAGE), 'utf8');
  return page.replaceAll(/```[\s\S]*?```/gu, '').replaceAll(/\s+/gu, ' ');
};

async function expectSeen(key: string, expected: unknown): Promise<void> {
  expect(await seen(key)).toEqual(expected);
}

async function expectWildcardSkipsDenied(): Promise<void> {
  const matched = field(await seen('throughWildcard'), 'value');
  expect(matched).toContain('sub/a.ts');
  expect(matched).not.toContain('denied/c.ts');
}

afterAll(cleanupProjects);

describe('the file-system recipe airlocks/fs.ts', () => {
  it('[FS-01] airlocks/fs.ts is written for a file that imports it', TIMEOUT, async () => {
    const dir = await makeProject({ 'src/uses.ts': IMPORTER, 'package.json': '{}' });
    const result = await generateModules(await projectInfo(dir), ['src/uses.ts'], realPorts);
    expect(result).toEqual([{ module: FS_ID, path: FS_ID, status: 'written' }]);
    expect(await readFileText(dir, FS_ID)).toBe(fsTemplate().text(PACKAGES_STYLE));
  });

  it('[FS-02] an existing module is reported present and keeps its bytes', TIMEOUT, async () => {
    const kept = 'export const readText = 1;\n';
    const dir = await makeProject({
      'src/uses.ts': IMPORTER,
      'package.json': '{}',
      [FS_ID]: kept,
    });
    const result = await generateModules(await projectInfo(dir), ['src/uses.ts'], realPorts);
    expect(result).toEqual([{ module: FS_ID, path: FS_ID, status: 'present' }]);
    expect(await readFileText(dir, FS_ID)).toBe(kept);
  });

  it('[FS-15] the kit import style takes core names from the kit and keeps the Node imports', () => {
    const kit = fsTemplate().text({ importStyle: 'kit', extension: '.ts' });
    const imported = [...kit.matchAll(/from '([^']+)'/gu)]
      .map((match) => match[1] ?? '')
      .toSorted();
    expect([...new Set(imported)]).toEqual(['@better-effect/kit', 'node:fs/promises', 'node:path']);
  });

  it('[FS-03] a text file is read', TIMEOUT, async () => {
    expect(await seen('text')).toEqual({ kind: 'ok', value: 'hello\n' });
  });

  it(
    '[B-FileSystem-misc01-02] a read that cannot work is a typed failure that keeps method, path, code and cause',
    TIMEOUT,
    async () => {
      const failures = await seen('textFailures');
      const root = await seen('root');
      const expected = [
        ['FsNotFound', 'ENOENT', 'nope'],
        ['FsBadResource', 'EISDIR', 'sub'],
        ['FsError', 'ERR_INVALID_ARG_VALUE', 'a\0b'],
      ].map(([name, code, file]) => ({
        kind: 'failure',
        name,
        method: 'readFile',
        path: join(String(root), String(file)),
        code,
        causeCode: code,
        transient: false,
      }));
      expect(failures).toEqual(expected);
    },
  );

  modeIt('[FS-04] a file without read permission is permission denied', TIMEOUT, async () => {
    await expectSeen('textDenied', failure('FsPermissionDenied', 'readFile', 'EACCES'));
  });

  it(
    '[B-FileSystem-coreother02-01] each errno code has its failure name and keeps method, path and code',
    TIMEOUT,
    async () => {
      const expected = [
        ['FsNotFound', 'ENOENT'],
        ['FsAlreadyExists', 'EEXIST'],
        ['FsBadResource', 'ENOTDIR'],
        ['FsBadResource', 'EISDIR'],
        ['FsPermissionDenied', 'EACCES'],
        ['FsPermissionDenied', 'EPERM'],
        ['FsError', 'EBUSY'],
      ].map(([name, code]) => [name, 'open', '/some/path', code]);
      expect(await seen('classified')).toEqual(expected);
    },
  );

  it(
    '[FS-05] making a folder that exists through the classifier fails FsAlreadyExists',
    TIMEOUT,
    async () => {
      expect(await seen('existing')).toEqual(failure('FsAlreadyExists', 'mkdir', 'EEXIST'));
    },
  );

  it(
    '[B-FileSystem-misc01-03] a value without a string code and an argument out of range are defects',
    TIMEOUT,
    async () => {
      const defect = { kind: 'defect', same: true };
      expect(await seen('misuse')).toEqual([defect, defect, defect, defect]);
    },
  );

  it(
    '[FS-06] a signal aborted before or right after the start ends the read and the listing aborted',
    TIMEOUT,
    async () => {
      expect(await seen('aborted')).toEqual([
        ['aborted', 'aborted'],
        ['aborted', 'aborted'],
      ]);
    },
  );

  it('[FS-07] a listing holds exactly the matches, relative to the root', TIMEOUT, async () => {
    expect(await seen('matches')).toEqual([
      found('sub/a.ts'),
      found('other/d.ts', 'sub/a.ts'),
      found('top.txt'),
      found(),
      found('sub/a.ts'),
      found('../outside/b.ts'),
    ]);
    expect(await seen('fromRelativeRoot')).toEqual(found('sub/a.ts'));
  });

  it(
    '[B-FileSystem-coreother02-02] a missing literal prefix and a root that is a file give an empty list',
    TIMEOUT,
    async () => {
      expect(await seen('empty')).toEqual([found(), found(), found(), found()]);
    },
  );

  modeIt(
    '[B-FileSystem-coreother02-02] a pattern that names an unreadable folder is permission denied',
    TIMEOUT,
    async () => {
      const denied = containing({
        kind: 'failure',
        name: 'FsPermissionDenied',
        code: 'EACCES',
      });
      await expectSeen('unreadable', [denied, denied, denied, denied]);
    },
  );

  modeIt(
    '[B-FileSystem-coreother02-02] a folder under an unlisted parent is listed and an unreadable folder met by a wildcard is skipped',
    TIMEOUT,
    async () => {
      await expectSeen('underUnlisted', found('unlisted/open/e.ts'));
      await expectWildcardSkipsDenied();
    },
  );

  it('[FS-08] a target inside the root resolves to its real path', TIMEOUT, async () => {
    const real = (value: string): object => ({ kind: 'ok', value });
    expect(await seen('inside')).toEqual([
      real('sub/a.ts'),
      real('sub/a.ts'),
      real('..dots'),
      real(''),
      real(''),
      real('sub/a.ts'),
    ]);
  });

  it(
    '[FS-09] an existing target outside the root is rejected with the root and the input as given',
    TIMEOUT,
    async () => {
      const each = containing(rejected);
      expect(await seen('outside')).toEqual([each, each, each, each, each]);
    },
  );

  it(
    '[FS-10] an outside target that does not exist is rejected like one that does',
    TIMEOUT,
    async () => {
      const each = containing(rejected);
      expect(await seen('outsideUnresolved')).toEqual([each, each, each, each, each]);
    },
  );

  it(
    '[FS-11] an inside input that cannot be resolved is a typed file-system failure',
    TIMEOUT,
    async () => {
      const named = (name: string, code: string): unknown =>
        containing({ kind: 'failure', name, code, transient: false });
      expect(await seen('insideUnresolved')).toEqual([
        named('FsNotFound', 'ENOENT'),
        named('FsNotFound', 'ENOENT'),
        named('FsBadResource', 'ENOTDIR'),
        named('FsError', 'ERR_INVALID_ARG_VALUE'),
        named('FsError', 'ELOOP'),
      ]);
    },
  );

  it(
    '[FS-12] the page shows the generated module and the guide links to the page',
    TIMEOUT,
    async () => {
      const page = await readFile(join(REPOSITORY_ROOT, PAGE), 'utf8');
      expect(page).toContain(`\`\`\`ts\n${fsTemplate().text(PACKAGES_STYLE).trimEnd()}\n\`\`\``);
      const guide = await readFile(join(REPOSITORY_ROOT, GUIDE), 'utf8');
      expect(guide).toMatch(/\]\((?:\.\/)?file-system-airlocks\.md[)#]/u);
    },
  );

  it(
    '[FS-13] the resolveWithin section states what is rejected and where a listing can reach',
    TIMEOUT,
    async () => {
      const section = (await pageProse()).split('## resolveWithin')[1] ?? '';
      for (const term of ['PathOutsideRoot', 'does not exist', 'relative to `root`', '`..`']) {
        expect(section).toContain(term);
      }
      expect(section).toContain('absolute pattern');
      expect(section).toContain('listByPattern');
      expect(section).toContain('untrusted');
    },
  );

  it(
    '[FS-14] the page says that the recipe does not bound the reads of Node',
    TIMEOUT,
    async () => {
      const prose = await pageProse();
      for (const term of ['not limit or cancel', 'between', 'D-60', '16', 'sibling']) {
        expect(prose).toContain(term);
      }
    },
  );
});
