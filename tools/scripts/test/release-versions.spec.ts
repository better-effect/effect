import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { layoutArgs, renderPackage } from '../../../packages/tools/new-package/src/index.ts';
import {
  bootstrapAlpha,
  majorChangesets,
  readGroupVersion,
  readVersionConstants,
  syncVersionConstants,
} from '../../../packages/tools/release-version/src/index.ts';
import { nxRunArgs } from '../../../packages/tools/repo-checks/src/index.ts';
import {
  REPO_ROOT,
  ALPHA_LINE,
  DEPS,
  RUN,
  PRESETS,
  SCAFFOLD,
  SITES,
  CONFIG,
  PRE,
  PENDING,
  OLD,
  NEXT,
  VALID_CONFIG,
  json,
  changeset,
  PATCH,
  write,
  read,
  isRecord,
  readObject,
  makeTree,
  snapshot,
  publicManifests,
  publicVersions,
  singleVersion,
  nextAlpha,
  spelledLiterals,
  literalSites,
  packageManifest,
  nestedTool,
  releaseTree,
  errorOf,
  stepValue,
  copyWorkspace,
  removeTempDirs,
  treeAt,
} from './support/release-versions-tree.ts';

const CHANGESET_BIN = path.join(REPO_ROOT, 'node_modules/@changesets/cli/bin.js');

afterAll(removeTempDirs);

function relativeSorted(root: string, files: readonly string[]): readonly string[] {
  return files.map((file) => path.relative(root, path.resolve(root, file))).toSorted();
}

function runRealChangesetVersion(root: string): void {
  execFileSync(process.execPath, [CHANGESET_BIN, 'version'], {
    cwd: root,
    env: { ...process.env, CI: '1' },
    stdio: 'pipe',
  });
}

describe('release-versions: the repository', () => {
  it('[RV-01] is configured for one fixed group in alpha prerelease mode', () => {
    expect(readObject(REPO_ROOT, CONFIG)).toMatchObject(VALID_CONFIG);
    expect(readObject(REPO_ROOT, PRE)).toMatchObject({ mode: 'pre', tag: 'alpha' });
  });

  it('[RV-02] holds one alpha version in every public package', () => {
    const version = singleVersion(REPO_ROOT);
    expect(version).toMatch(ALPHA_LINE);
    expect(stepValue(readGroupVersion(treeAt(REPO_ROOT)))).toBe(version);
  });

  it('[RV-05] has no pending major changeset', () => {
    expect(stepValue(majorChangesets(REPO_ROOT))).toStrictEqual([]);
  });

  it('[RV-08] spells the group version in every literal', () => {
    const version = stepValue(readGroupVersion(treeAt(REPO_ROOT)));
    const constants = stepValue(readVersionConstants(treeAt(REPO_ROOT)));
    expect(
      relativeSorted(REPO_ROOT, [...new Set(constants.map((entry) => entry.file))]),
    ).toStrictEqual([...SITES].toSorted());
    const names = constants.map((entry) => entry.name);
    expect(
      ['CLI_VERSION', 'PLUGIN_VERSION', 'SCAFFOLD_VERSION'].filter((name) => !names.includes(name)),
    ).toStrictEqual([]);
    expect([...new Set(constants.map((entry) => entry.version))]).toStrictEqual([version]);
    expect([...new Set(spelledLiterals(REPO_ROOT))]).toStrictEqual([version]);
    const parsed = layoutArgs(nxRunArgs('packages/tools/new-package'));
    const scaffolded = renderPackage({
      name: 'probe',
      kind: 'package',
      peers: [],
      description: 'probe',
      layout: parsed?.layout ?? unreachable('the run target of new-package names no layout'),
    }).find((file) => file.path === 'packages/probe/package.json');
    expect(JSON.parse(String(scaffolded?.content))).toMatchObject({ version });
  });

  it('[RV-11] wires changesets in the root manifest', () => {
    const root = readObject(REPO_ROOT, 'package.json');
    expect(root['scripts']).toMatchObject({
      changeset: 'changeset',
      'release:version': 'nx run tools-release-version:run',
    });
    const developed = root['devDependencies'];
    expect(isRecord(developed) ? Object.keys(developed) : []).toContain('@changesets/cli');
    expect(readObject(REPO_ROOT, 'node_modules/@changesets/cli/package.json')['version']).toBe(
      '3.1.0',
    );
  });
});

describe('release-versions: the real changeset version', () => {
  it('[RV-03] moves the whole group to the next alpha', () => {
    const root = copyWorkspace();
    const expected = nextAlpha(singleVersion(root));
    const summary = 'Breaking: `retry` is renamed to `attempt`.';
    write(root, '.changeset/rename-option.md', changeset("'@better-effect/core': minor", summary));
    runRealChangesetVersion(root);
    expect(singleVersion(root)).toBe(expected);
    expect(read(root, 'packages/core/CHANGELOG.md')).toContain(summary);
    expect(existsSync(path.join(root, '.changeset/pre/rename-option.md'))).toBe(true);
    expect(existsSync(path.join(root, '.changeset/rename-option.md'))).toBe(false);
  });

  it('[RV-04] takes a new package of the scope into the group without a config change', () => {
    const root = copyWorkspace();
    const before = singleVersion(root);
    const expected = nextAlpha(before);
    write(root, 'packages/extra/package.json', packageManifest('extra', before));
    write(root, PENDING, PATCH);
    const config = read(root, CONFIG);
    runRealChangesetVersion(root);
    expect(readObject(root, 'packages/extra/package.json')['version']).toBe(expected);
    expect(singleVersion(root)).toBe(expected);
    expect(read(root, CONFIG)).toBe(config);
  });

  it('[RV-12] gives alpha.1 after the bootstrap moved the group to alpha.0', () => {
    const root = copyWorkspace();
    const current = singleVersion(root);
    const members = publicManifests(root).map((manifest) => manifest.file);
    for (const file of members) {
      write(root, file, read(root, file).replace(`"version": "${current}"`, '"version": "0.1.0"'));
    }
    for (const file of SITES) {
      write(root, file, read(REPO_ROOT, file).replaceAll(`'${current}'`, "'0.1.0'"));
    }
    write(root, PENDING, PATCH);
    const before = snapshot(root);
    const changed = stepValue(bootstrapAlpha(treeAt(root)));
    const after = snapshot(root);
    const expected = [...members, ...SITES].toSorted();
    expect(relativeSorted(root, changed)).toStrictEqual(expected);
    expect(
      Object.keys({ ...before, ...after })
        .filter((file) => before[file] !== after[file])
        .toSorted(),
    ).toStrictEqual(expected);
    expect(publicVersions(root)).toStrictEqual(['0.1.0-alpha.0']);
    expect([...new Set(spelledLiterals(root))]).toStrictEqual(['0.1.0-alpha.0']);
    runRealChangesetVersion(root);
    expect(publicVersions(root)).toStrictEqual(['0.1.0-alpha.1']);
  });
});

describe('release-versions: reading', () => {
  const spellings: readonly (readonly [string, string])[] = [
    ['single quotes around the package', "'@better-effect/wire': major"],
    ['double quotes around the package', '"@better-effect/wire": major'],
    ['no quotes', 'plain-package: major'],
    ['a double-quoted bump', `'@better-effect/wire': "major"`],
    ['a single-quoted bump', "'@better-effect/wire': 'major'"],
    ['a bump followed by a comment', "'@better-effect/wire': major # breaking"],
  ];
  for (const [label, entry] of spellings) {
    it(`[RV-05] names the changeset with a major entry written with ${label}`, () => {
      const root = makeTree({
        [CONFIG]: json(VALID_CONFIG),
        '.changeset/README.md': changeset("'@better-effect/core': major", 'Documentation only.'),
        '.changeset/small-cat.md': changeset(
          "'@better-effect/core': patch # not a major",
          'Not a major: major.',
        ),
        '.changeset/big-owl.md': changeset(`'@better-effect/core': patch\n${entry}`, 'Large.'),
      });
      const found = stepValue(majorChangesets(root));
      expect(found).toHaveLength(1);
      expect(path.basename(String(found[0]))).toBe('big-owl.md');
    });
  }

  it('[RV-06] throws for differing versions and names the packages', () => {
    const root = makeTree({
      'packages/core/package.json': packageManifest('core', '0.1.0-alpha.1'),
      'packages/wire/package.json': packageManifest('wire', '0.1.0-alpha.2'),
    });
    const message = errorOf(() => readGroupVersion(treeAt(root)));
    expect(message).toContain('@better-effect/core');
    expect(message).toContain('@better-effect/wire');
  });

  it('[ACL-56] readGroupVersion of a folder with no manifest is a failure, not a throw', () => {
    const root = makeTree({});
    expect(() => readGroupVersion(treeAt(root))).not.toThrow();
    expect(readGroupVersion(treeAt(root)).kind).toBe('failure');
  });

  it('[RV-06] ignores a private package', () => {
    expect(stepValue(readGroupVersion(treeAt(makeTree(releaseTree(OLD)))))).toBe(OLD);
  });

  it('[RV-23] [regression] ignores a private tool package under packages/tools', () => {
    const root = makeTree(releaseTree(OLD, nestedTool('0.1.0-alpha.0')));
    expect(stepValue(readGroupVersion(treeAt(root)))).toBe(OLD);
  });
});

describe('release-versions: the literal sync', () => {
  it('[RV-07] rewrites every literal and nothing else', () => {
    const root = makeTree(literalSites(OLD, OLD));
    const changed = stepValue(syncVersionConstants(treeAt(root), NEXT));
    expect(relativeSorted(root, changed)).toStrictEqual([...SITES].toSorted());
    for (const [file, content] of Object.entries(literalSites(NEXT, OLD))) {
      expect(read(root, file)).toBe(content);
    }
  });

  const constants: readonly (readonly [string, string])[] = [
    [DEPS, 'RELEASE_VERSIONS'],
    [RUN, 'CLI_VERSION'],
    [PRESETS, 'PLUGIN_VERSION'],
    [SCAFFOLD, 'SCAFFOLD_VERSION'],
  ];
  for (const [file, name] of constants) {
    it(`[RV-09] writes nothing when ${name} is gone from its file`, () => {
      const sites = literalSites(OLD, OLD);
      const root = makeTree({ ...sites, [file]: String(sites[file]).replaceAll(name, 'MOVED') });
      const before = snapshot(root);
      expect(errorOf(() => syncVersionConstants(treeAt(root), NEXT))).toContain(
        path.basename(file),
      );
      expect(snapshot(root)).toStrictEqual(before);
    });

    it(`[RV-09] writes nothing when the file of ${name} is missing`, () => {
      const root = makeTree({ ...literalSites(OLD, OLD), [file]: null });
      const before = snapshot(root);
      expect(errorOf(() => syncVersionConstants(treeAt(root), NEXT))).toContain(
        path.basename(file),
      );
      expect(snapshot(root)).toStrictEqual(before);
    });
  }

  it('[RV-24] a version record written with Object.freeze ends at its own closing brace', () => {
    const frozenRecord = [
      'export const RELEASE_VERSIONS: Readonly<Record<string, string>> = Object.freeze({',
      `  '@better-effect/core': '${OLD}',`,
      '});',
      '',
      "export const DepSource = { kind: 'registry', mode: 'tarballs' };",
      '',
    ].join('\n');
    const root = makeTree({ ...literalSites(OLD, OLD), [DEPS]: frozenRecord });
    stepValue(syncVersionConstants(treeAt(root), NEXT));
    expect(read(root, DEPS)).toBe(frozenRecord.replaceAll(`'${OLD}'`, `'${NEXT}'`));
  });

  it('[RV-25] [regression] a plain object record still ends at its closing brace', () => {
    const root = makeTree(literalSites(OLD, OLD));
    stepValue(syncVersionConstants(treeAt(root), NEXT));
    expect(read(root, DEPS)).toBe(literalSites(NEXT, OLD)[DEPS]);
  });

  it('[RV-26] spelledLiterals ends a frozen version record at its own closing brace', () => {
    const frozenRecord = [
      'export const RELEASE_VERSIONS: Readonly<Record<string, string>> = Object.freeze({',
      `  '@better-effect/core': '${OLD}',`,
      '});',
      '',
      "export const LABELS = { 'dep-kind': 'registry' };",
      '',
    ].join('\n');
    const root = makeTree({ ...literalSites(OLD, OLD), [DEPS]: frozenRecord });
    expect(spelledLiterals(root)).toStrictEqual([OLD, OLD, OLD, OLD]);
  });
});
