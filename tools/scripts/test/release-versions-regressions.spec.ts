import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  majorChangesets,
  releaseVersion,
} from '../../../packages/tools/release-version/src/index.ts';
import {
  REPO_ROOT,
  DEPS,
  RUN,
  PRESETS,
  SCAFFOLD,
  OLD,
  NEXT,
  json,
  changeset,
  write,
  read,
  makeTree,
  snapshot,
  literalSites,
  NESTED_MANIFEST,
  NESTED_CHANGELOG,
  NESTED_NAME,
  nestedManifest,
  nestedTool,
  releaseTree,
  consume,
  caughtFrom,
  errorOf,
  stepValue,
  raise,
  removeTempDirs,
  treeAt,
  TREE_ARGS,
} from './support/release-versions-tree.ts';

const TOOL = 'packages/tools/release-version';
const SCRIPT = `${TOOL}/src/main.ts`;
const USAGE = 'usage: pnpm release:version';
const MAJOR_FILE = '.changeset/big-owl.md';
const PAST = new Date('2000-01-02T03:04:05Z');
const READ_ONLY = 0o444;
const COMMAND_TIMEOUT_MS = 30_000;
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';

afterAll(removeTempDirs);

function scriptCopy(): string {
  const root = makeTree({ 'package.json': json({ type: 'module' }) });
  const tool = path.join(REPO_ROOT, TOOL);
  mkdirSync(path.join(root, TOOL), { recursive: true });
  cpSync(path.join(tool, 'src'), path.join(root, TOOL, 'src'), { recursive: true });
  copyFileSync(path.join(tool, 'package.json'), path.join(root, TOOL, 'package.json'));
  symlinkSync(path.join(tool, 'node_modules'), path.join(root, TOOL, 'node_modules'), 'dir');
  return root;
}

function runNode(root: string, args: readonly string[], input = '') {
  return spawnSync(process.execPath, args, {
    cwd: root,
    input,
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
  });
}

describe('release-versions: bump forms', () => {
  const indented: readonly (readonly [string, string])[] = [
    ['bare', '  major'],
    ['in double quotes', '  "major"'],
    ['in single quotes', "  'major'"],
    ['after a comment line', '  # why\n  major'],
  ];
  for (const [label, bump] of indented) {
    it(`[RV-15] [regression] names a major written ${label} on an indented line`, () => {
      const bumps = `'@better-effect/wire':\n${bump}`;
      const root = makeTree({ [MAJOR_FILE]: changeset(bumps, 'Large.') });
      expect(stepValue(majorChangesets(root))).toStrictEqual([MAJOR_FILE]);
    });
  }

  const major = (bumps: string): string => changeset(bumps, 'Large.');
  const unjudged: readonly (readonly [string, string])[] = [
    ['a flow map', major("{'@better-effect/core': major}")],
    ['a block scalar', major("'@better-effect/core': |-\n  major")],
    [
      'an anchor with an alias',
      major("'@better-effect/core': &bump major\n'@better-effect/wire': *bump"),
    ],
    ['a tag', major("'@better-effect/core': !!str major")],
    ['an escape', major(String.raw`'@better-effect/core': "maj\x6Fr"`)],
    ['a question mark key', major("? '@better-effect/core'\n: major")],
    ['an indented map', major("  '@better-effect/core': major\n  '@better-effect/wire': major")],
    ['text before the first fence', `A note.\n${major("'@better-effect/core': major")}`],
  ];
  for (const [label, content] of unjudged) {
    it(`[RV-16] [regression] stops on ${label} and names the file`, () => {
      const root = makeTree({ [MAJOR_FILE]: content });
      expect(errorOf(() => majorChangesets(root))).toContain(MAJOR_FILE);
    });
  }

  it('[RV-17] [regression] reads an empty front matter as no release', () => {
    const root = makeTree({ [MAJOR_FILE]: '---\n---\n\nNothing to release.\n' });
    expect(stepValue(majorChangesets(root))).toStrictEqual([]);
  });
});

describe('release-versions: the restore', () => {
  it('[RV-18] [regression] does not write a path whose bytes did not change', () => {
    const root = makeTree(releaseTree(OLD));
    const unchanged = path.join(root, DEPS);
    chmodSync(unchanged, READ_ONLY);
    utimesSync(unchanged, PAST, PAST);
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(treeAt(root), () => {
        consume(root, NEXT);
        raise(failure);
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toStrictEqual(before);
    expect(statSync(unchanged).mtimeMs).toBe(PAST.getTime());
  });

  it('[RV-19] [regression] names a path it cannot restore and still restores the later ones', () => {
    const root = makeTree(releaseTree(OLD));
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(treeAt(root), () => {
        rmSync(path.join(root, RUN));
        write(root, `${RUN}/occupied.txt`, 'a folder now\n');
        write(root, PRESETS, 'export const overwritten = 1;\n');
        write(root, SCAFFOLD, 'export const overwritten = 2;\n');
        raise(failure);
      }),
    );
    expect(caught).toBeInstanceOf(AggregateError);
    expect(caught instanceof Error ? caught.message : '').toContain(RUN);
    expect(caught instanceof Error ? caught.cause : undefined).toBe(failure);
    const sites = literalSites(OLD, OLD);
    expect(read(root, PRESETS)).toBe(sites[PRESETS]);
    expect(read(root, SCAFFOLD)).toBe(sites[SCAFFOLD]);
  });
});

describe('release-versions: the nested tool packages', () => {
  it('[RV-22] restores a private tool package byte for byte when the run fails', () => {
    const root = makeTree(releaseTree(OLD, nestedTool(OLD)));
    const before = snapshot(root);
    const failure = new Error('runner exploded');
    const caught = caughtFrom(() =>
      releaseVersion(treeAt(root), (cwd) => {
        consume(cwd, NEXT);
        write(cwd, NESTED_MANIFEST, nestedManifest(NEXT));
        write(cwd, NESTED_CHANGELOG, `# ${NESTED_NAME}\n\n## ${NEXT}\n`);
        raise(failure);
      }),
    );
    expect(caught).toBe(failure);
    expect(snapshot(root)).toStrictEqual(before);
  });
});

describe('release-versions: how the script starts', () => {
  const imports = (root: string): string =>
    `await import(${JSON.stringify(pathToFileURL(path.join(root, SCRIPT)).href)});`;
  const starts: readonly (readonly [string, (root: string) => ReturnType<typeof runNode>])[] = [
    [
      'standard input',
      (root) => runNode(root, [QUIET_LOADER, '--input-type=module', '-'], imports(root)),
    ],
    [
      'eval mode with a missing path',
      (root) => {
        const missing = path.join(root, 'missing');
        return runNode(root, [QUIET_LOADER, '--input-type=module', '-e', imports(root), missing]);
      },
    ],
  ];
  for (const [label, start] of starts) {
    it(`[RV-20] [regression] runs nothing when imported from ${label}`, () => {
      const result = start(scriptCopy());
      expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toStrictEqual(
        {
          status: 0,
          stdout: '',
          stderr: '',
        },
      );
    });
  }

  it('[RV-21] [regression] reports an unknown argument by its own path and through a link', () => {
    const root = scriptCopy();
    symlinkSync(path.join(root, path.dirname(SCRIPT)), path.join(root, 'linked'), 'dir');
    for (const script of [SCRIPT, path.join('linked', path.basename(SCRIPT))]) {
      const result = runNode(root, [path.join(root, script), ...TREE_ARGS, '--nope']);
      expect({ script, status: result.status }).toStrictEqual({ script, status: 2 });
      expect(result.stderr).toContain(USAGE);
    }
  });
});
