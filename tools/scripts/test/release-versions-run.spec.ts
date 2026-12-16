import { existsSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  bootstrapAlpha,
  releaseVersion,
} from '../../../packages/tools/release-version/src/index.ts';
import type { VersionRunner } from '../../../packages/tools/release-version/src/index.ts';
import {
  REPO_ROOT,
  DEPS,
  RUN,
  PRESETS,
  SITES,
  CONFIG,
  PRE,
  PENDING,
  CONSUMED,
  OLD,
  NEXT,
  VALID_CONFIG,
  json,
  changeset,
  PATCH,
  write,
  read,
  makeTree,
  snapshot,
  publicVersions,
  singleVersion,
  nextAlpha,
  spelledLiterals,
  literalSites,
  packageManifest,
  releaseTree,
  consume,
  errorOf,
  stepValue,
  raise,
  copyFromRepo,
  copyWorkspace,
  removeTempDirs,
  treeAt,
} from './support/release-versions-tree.ts';
import type { Files } from './support/release-versions-tree.ts';

afterAll(removeTempDirs);

interface Refusal {
  readonly label: string;
  readonly files: Files;
  readonly reason: RegExp;
}

function withoutCommit(): string {
  const entries = Object.entries(VALID_CONFIG).filter(([key]) => key !== 'commit');
  return json(Object.fromEntries(entries));
}

function siteWithout(version: string, file: string, name: string): Files {
  return { [file]: String(literalSites(version, OLD)[file]).replaceAll(name, 'MOVED') };
}

describe('release-versions: a release run', () => {
  it('[RV-10] calls the runner once and then moves the literals', () => {
    const root = makeTree(releaseTree(OLD));
    const calls: string[] = [];
    const result = stepValue(
      releaseVersion(treeAt(root), (cwd) => {
        calls.push(path.resolve(cwd));
        consume(cwd, NEXT);
      }),
    );
    expect(calls).toStrictEqual([root]);
    expect(result).toBe(NEXT);
    for (const [file, content] of Object.entries(literalSites(NEXT, OLD))) {
      expect(read(root, file)).toBe(content);
    }
    expect(existsSync(path.join(root, CONSUMED))).toBe(true);
  });

  it('[RV-10] runs the real changeset version when no runner is given', () => {
    const root = copyWorkspace();
    for (const file of SITES) {
      copyFromRepo(root, file);
    }
    symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    write(root, PENDING, PATCH);
    const expected = nextAlpha(singleVersion(root));
    expect(stepValue(releaseVersion(treeAt(root)))).toBe(expected);
    expect(publicVersions(root)).toStrictEqual([expected]);
    expect([...new Set(spelledLiterals(root))]).toStrictEqual([expected]);
    expect(existsSync(path.join(root, CONSUMED))).toBe(true);
  });

  const refusals: readonly Refusal[] = [
    {
      label: 'no config.json',
      files: releaseTree(OLD, { [CONFIG]: null }),
      reason: /config\.json/,
    },
    {
      label: 'a config.json that is not JSON',
      files: releaseTree(OLD, { [CONFIG]: '{ "commit": false,' }),
      reason: /config\.json/,
    },
    {
      label: 'commit true',
      files: releaseTree(OLD, { [CONFIG]: json({ ...VALID_CONFIG, commit: true }) }),
      reason:
        /\.changeset\/config\.json: commit must be false, got true; release:version never commits/,
    },
    {
      label: 'commit absent',
      files: releaseTree(OLD, { [CONFIG]: withoutCommit() }),
      reason:
        /\.changeset\/config\.json: commit must be false, got .+; release:version never commits/,
    },
    { label: 'no pre.json', files: releaseTree(OLD, { [PRE]: null }), reason: /pre/i },
    {
      label: 'another prerelease mode',
      files: releaseTree(OLD, { [PRE]: json({ mode: 'exit', tag: 'alpha' }) }),
      reason: /pre/i,
    },
    {
      label: 'another tag',
      files: releaseTree(OLD, { [PRE]: json({ mode: 'pre', tag: 'beta' }) }),
      reason: /alpha|beta/,
    },
    {
      label: 'a pending major',
      files: releaseTree(OLD, {
        '.changeset/big-owl.md': changeset("'@better-effect/core': major", 'Large.'),
      }),
      reason: /big-owl/,
    },
    {
      label: 'a pending major written as a quoted value',
      files: releaseTree(OLD, {
        '.changeset/big-elk.md': changeset(`'@better-effect/core': "major"`, 'Large.'),
      }),
      reason: /big-elk/,
    },
    {
      label: 'differing group versions',
      files: releaseTree(OLD, { 'packages/wire/package.json': packageManifest('wire', NEXT) }),
      reason: /@better-effect\/wire/,
    },
    { label: 'everything at 0.1.0', files: releaseTree('0.1.0'), reason: /--bootstrap-alpha/ },
    {
      label: 'a group at 0.1.1-alpha.0',
      files: releaseTree('0.1.1-alpha.0'),
      reason: /0\.1\.1-alpha\.0/,
    },
    { label: 'a group at 0.2.0', files: releaseTree('0.2.0'), reason: /0\.2\.0/ },
    {
      label: 'a missing literal',
      files: releaseTree(OLD, siteWithout(OLD, RUN, 'CLI_VERSION')),
      reason: /run\.ts|CLI_VERSION/,
    },
    {
      label: 'a literal that differs',
      files: releaseTree(OLD, { [PRESETS]: String(literalSites(NEXT, OLD)[PRESETS]) }),
      reason: /presets\.ts|PLUGIN_VERSION/,
    },
    {
      label: 'one RELEASE_VERSIONS entry that differs',
      files: releaseTree(OLD, {
        [DEPS]: String(literalSites(OLD, OLD)[DEPS]).replace(
          `'@better-effect/kit': '${OLD}'`,
          `'@better-effect/kit': '${NEXT}'`,
        ),
      }),
      reason: /deps\.ts|RELEASE_VERSIONS/,
    },
  ];
  for (const refusal of refusals) {
    it(`[RV-10] refuses ${refusal.label} before the runner`, () => {
      const root = makeTree(refusal.files);
      const before = snapshot(root);
      let calls = 0;
      const message = errorOf(() =>
        releaseVersion(treeAt(root), () => {
          calls += 1;
        }),
      );
      expect(message).toMatch(refusal.reason);
      expect(calls).toBe(0);
      expect(snapshot(root)).toStrictEqual(before);
    });
  }

  const failures: readonly (readonly [string, VersionRunner, RegExp])[] = [
    [
      'the runner throws midway',
      (root) => {
        consume(root, NEXT);
        raise(new Error('runner exploded'));
      },
      /runner exploded/,
    ],
    [
      'the literal sync fails afterwards',
      (root) => {
        consume(root, NEXT);
        write(root, RUN, 'export const MOVED = 1;\n');
      },
      /run\.ts|CLI_VERSION/,
    ],
    [
      'the runner moves only some packages',
      (root) => {
        consume(root, NEXT);
        write(root, 'packages/wire/package.json', packageManifest('wire', OLD));
      },
      /@better-effect\/wire/,
    ],
    [
      'the runner leaves the alpha line',
      (root) => {
        consume(root, '0.1.1-alpha.0');
      },
      /changeset version produced 0\.1\.1-alpha\.0, which is off the 0\.1\.0-alpha\.N line; the tree is restored/,
    ],
  ];
  for (const [label, runner, reason] of failures) {
    it(`[RV-14] restores the tree byte for byte when ${label}`, () => {
      const edited = `// uncommitted edit\n${String(literalSites(OLD, OLD)[DEPS])}`;
      const root = makeTree(releaseTree(OLD, { [DEPS]: edited }));
      const before = snapshot(root);
      expect(errorOf(() => releaseVersion(treeAt(root), runner))).toMatch(reason);
      expect(snapshot(root)).toStrictEqual(before);
    });
  }
});

describe('release-versions: the bootstrap', () => {
  const base = (overrides: Files = {}): Files => releaseTree('0.1.0', overrides);
  const refusals: readonly Refusal[] = [
    { label: 'no pre.json', files: base({ [PRE]: null }), reason: /pre/i },
    {
      label: 'another prerelease mode',
      files: base({ [PRE]: json({ mode: 'exit', tag: 'alpha' }) }),
      reason: /pre/i,
    },
    {
      label: 'another tag',
      files: base({ [PRE]: json({ mode: 'pre', tag: 'beta' }) }),
      reason: /alpha|beta/,
    },
    {
      label: 'one manifest at another version',
      files: base({ 'packages/wire/package.json': packageManifest('wire', '0.1.1') }),
      reason: /wire/,
    },
    {
      label: 'a consumed changeset',
      files: base({ '.changeset/pre/old-fox.md': PATCH }),
      reason: /old-fox|\.changeset\/pre|consumed/,
    },
    {
      label: 'a missing literal',
      files: base(siteWithout('0.1.0', RUN, 'CLI_VERSION')),
      reason: /run\.ts|CLI_VERSION/,
    },
    {
      label: 'a literal that is not 0.1.0',
      files: base({ [PRESETS]: String(literalSites('0.0.9', OLD)[PRESETS]) }),
      reason: /presets\.ts|PLUGIN_VERSION/,
    },
  ];
  for (const refusal of refusals) {
    it(`[RV-13] refuses ${refusal.label} and writes nothing`, () => {
      const root = makeTree(refusal.files);
      const before = snapshot(root);
      expect(errorOf(() => bootstrapAlpha(treeAt(root)))).toMatch(refusal.reason);
      expect(snapshot(root)).toStrictEqual(before);
    });
  }

  it('[RV-13] refuses a second run and writes nothing', () => {
    const root = makeTree(base());
    stepValue(bootstrapAlpha(treeAt(root)));
    const before = snapshot(root);
    expect(errorOf(() => bootstrapAlpha(treeAt(root)))).toMatch(/0\.1\.0/);
    expect(snapshot(root)).toStrictEqual(before);
  });
});
