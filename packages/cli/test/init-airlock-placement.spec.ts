import { afterAll, describe, expect, it } from '@rstest/core';
import {
  ROOT_AIRLOCKS,
  airlockPlacementOf,
  airlocksLine,
  chooseAirlockPlacement,
  readAirlockPlacement,
} from '../src/init/placement.ts';
import type { AirlockPlacement, AirlockPlacementFacts } from '../src/init/placement.ts';
import { readWorkspacePackages, workspacePatterns } from '../src/init/workspace-packages.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import { loadProject } from '../src/project.ts';
import { runInit } from '../src/init/stage.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const STYLE = { importStyle: 'packages', extension: '.ts' } as const;

const facts = (overrides: Partial<AirlockPlacementFacts> = {}): AirlockPlacementFacts => ({
  layout: 'monorepo',
  manifest: { name: '@acme/root' },
  packages: [],
  files: ['nx.json'],
  patterns: ['apps/*', 'libs/*'],
  ...overrides,
});

describe('airlock placement', () => {
  it('[APL-01] [regression] nx.json with libs patterns gives libs/airlocks', () => {
    expect(chooseAirlockPlacement(facts())).toMatchObject({
      kind: 'library',
      folder: 'libs/airlocks',
      name: '@acme/airlocks',
      isLinked: true,
    });
  });

  it('[APL-02] [regression] pnpm packages gives packages/airlocks when apps comes first', () => {
    expect(
      chooseAirlockPlacement(
        facts({ files: ['pnpm-workspace.yaml'], patterns: ['apps/*', 'packages/*'] }),
      ),
    ).toMatchObject({ kind: 'library', folder: 'packages/airlocks' });
  });

  it('[APL-03] [regression] turbo with a workspaces list uses the first non-app pattern', async () => {
    const world = fakeWorld({
      files: { '/p/package.json': '{}', '/p/turbo.json': '{}', '/p/apps/api/package.json': '{}' },
    });
    await expect(
      valueOfOp(
        readAirlockPlacement(
          '/p',
          { name: '@acme/root', workspaces: ['app/*', 'modules/*'] },
          world.ports,
        ),
      ),
    ).resolves.toMatchObject({ folder: 'modules/airlocks' });
  });

  it('[APL-04] [regression] a workspaces object with packages is read', async () => {
    const world = fakeWorld({
      files: { '/p/package.json': '{}', '/p/apps/api/package.json': '{}' },
    });
    await expect(
      valueOfOp(
        readAirlockPlacement(
          '/p',
          { name: '@acme/root', workspaces: { packages: ['app/*', 'modules/*'] } },
          world.ports,
        ),
      ),
    ).resolves.toMatchObject({ folder: 'modules/airlocks' });
  });

  it('[APL-05] [regression] nx with only packages patterns chooses packages/airlocks', () => {
    expect(chooseAirlockPlacement(facts({ patterns: ['packages/*'] }))).toMatchObject({
      folder: 'packages/airlocks',
    });
  });

  it('[APL-06] [regression] an apps-only workspace chooses an unlinked libs folder', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/pnpm-workspace.yaml': 'packages: [apps/*]',
        '/p/apps/api/package.json': '{"name":"@acme/api"}',
      },
    });
    await expect(
      valueOfOp(readAirlockPlacement('/p', { name: '@acme/root' }, world.ports)),
    ).resolves.toMatchObject({ folder: 'libs/airlocks', isLinked: false });
  });

  it('[APL-07] [regression] single app uses the root placement', () => {
    expect(chooseAirlockPlacement(facts({ layout: 'single-app' }))).toStrictEqual(ROOT_AIRLOCKS);
  });

  it('[APL-08] [regression] existing airlocks package keeps its name and invalid names stay unlinked', () => {
    expect(
      chooseAirlockPlacement(
        facts({ packages: [{ folder: 'tools/airlocks', name: '@acme/airlocks', isApp: false }] }),
      ),
    ).toMatchObject({ folder: 'tools/airlocks', name: '@acme/airlocks' });
    expect(
      chooseAirlockPlacement(
        facts({ packages: [{ folder: 'tools/airlocks', name: undefined, isApp: false }] }),
      ),
    ).toMatchObject({ folder: 'tools/airlocks', isLinked: false });
    expect(
      chooseAirlockPlacement(
        facts({
          patterns: ['apps/*', 'libs/*', 'tools/*'],
          packages: [{ folder: 'tools/airlocks', name: '@team/doors', isApp: false }],
        }),
      ),
    ).toMatchObject({ folder: 'tools/airlocks', name: '@team/doors', isLinked: true });
  });

  it('[APL-09] [regression] an existing root airlocks folder stays in use', async () => {
    const expected = {
      kind: 'app-folder',
      folder: 'airlocks',
      moduleFolder: 'airlocks',
      policiesFile: 'src/policies.ts',
      evidence: 'existing airlocks folder',
    };
    expect(
      chooseAirlockPlacement(facts({ files: ['nx.json', 'airlocks/unknown.ts'] })),
    ).toStrictEqual(expected);
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/nx.json': '{}',
        '/p/airlocks/unknown.ts': 'export {};',
      },
    });
    await expect(
      valueOfOp(readAirlockPlacement('/p', { name: '@acme/root' }, world.ports)),
    ).resolves.toStrictEqual(expected);
  });

  it('[APL-10] [regression] single-app override wins in a monorepo', async () => {
    expect(chooseAirlockPlacement(facts({ override: 'single-app' }))).toStrictEqual(ROOT_AIRLOCKS);
    const manifest = { name: 'acme', 'better-effect': { init: { layout: 'single-app' } } };
    const world = fakeWorld({
      files: { '/p/package.json': JSON.stringify(manifest), '/p/nx.json': '{}' },
    });
    await expect(
      valueOfOp(readAirlockPlacement('/p', manifest, world.ports)),
    ).resolves.toStrictEqual(ROOT_AIRLOCKS);
  });

  it('[APL-12] [regression] invalid and excluded pnpm patterns and non-text entries are ignored', () => {
    expect(
      chooseAirlockPlacement(
        facts({
          files: ['pnpm-workspace.yaml'],
          patterns: ['../outside/*', '/absolute/*', '!packages/*', 'libs/*'],
        }),
      ),
    ).toMatchObject({ folder: 'libs/airlocks' });
    expect(workspacePatterns({ workspaces: ['apps/*', 1, null] }, undefined)).toStrictEqual([
      'apps/*',
    ]);
    expect(
      workspacePatterns({ workspaces: { packages: ['apps/*', false] } }, undefined),
    ).toStrictEqual(['apps/*']);
  });

  it('[APL-11] [regression] broken manifests and marker files give each table placement', async () => {
    const libraryPlacement = (
      evidence: string,
      name: string,
      isLinked: boolean,
    ): AirlockPlacement => ({
      kind: 'library' as const,
      folder: 'libs/airlocks',
      moduleFolder: 'libs/airlocks/src',
      policiesFile: 'libs/airlocks/src/policies.ts',
      evidence,
      name,
      isLinked,
      packages: [],
    });
    const cases: readonly {
      readonly manifest: Readonly<Record<string, unknown>>;
      readonly manifestText: string | undefined;
      readonly files: Readonly<Record<string, string>>;
      readonly expected: AirlockPlacement;
    }[] = [
      { manifest: {}, manifestText: undefined, files: {}, expected: ROOT_AIRLOCKS },
      { manifest: {}, manifestText: '', files: {}, expected: ROOT_AIRLOCKS },
      { manifest: {}, manifestText: '{', files: {}, expected: ROOT_AIRLOCKS },
      { manifest: {}, manifestText: '[1]', files: {}, expected: ROOT_AIRLOCKS },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/pnpm-workspace.yaml': '' },
        expected: libraryPlacement('pnpm-workspace.yaml', '@acme/airlocks', false),
      },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/pnpm-workspace.yaml': 'packages: [' },
        expected: libraryPlacement('pnpm-workspace.yaml', '@acme/airlocks', false),
      },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/nx.json': '' },
        expected: libraryPlacement('nx.json', '@acme/airlocks', false),
      },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/nx.json': '{' },
        expected: libraryPlacement('nx.json', '@acme/airlocks', false),
      },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/turbo.json': '' },
        expected: libraryPlacement('turbo.json', '@acme/airlocks', false),
      },
      {
        manifest: { name: 'acme' },
        manifestText: '{"name":"acme"}',
        files: { '/p/turbo.json': '{' },
        expected: libraryPlacement('turbo.json', '@acme/airlocks', false),
      },
      {
        manifest: {},
        manifestText: '{',
        files: { '/p/nx.json': '{}' },
        expected: libraryPlacement('nx.json', '@workspace/airlocks', false),
      },
      {
        manifest: {},
        manifestText: '{',
        files: { '/p/pnpm-workspace.yaml': "packages: ['libs/*']" },
        expected: libraryPlacement('pnpm-workspace.yaml', '@workspace/airlocks', true),
      },
    ];
    for (const testCase of cases) {
      const rootFile: Record<string, string> =
        testCase.manifestText === undefined ? {} : { '/p/package.json': testCase.manifestText };
      const world = fakeWorld({ files: { ...rootFile, ...testCase.files } });
      await expect(
        valueOfOp(readAirlockPlacement('/p', testCase.manifest, world.ports)),
      ).resolves.toStrictEqual(testCase.expected);
    }
  });

  it('[APL-13] [regression] a port that throws leaves loadProject working and gives the root placement', async () => {
    const world = fakeWorld({
      files: { '/p/package.json': '{"name":"@acme/root"}', '/p/nx.json': '{}' },
    });
    const project = await valueOfOp(loadProject('/p', 'packages', world.ports));
    await expect(valueOfOp(airlockPlacementOf(project, world.ports))).resolves.toMatchObject({
      kind: 'library',
      folder: 'libs/airlocks',
      name: '@acme/airlocks',
    });
    const broken = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        exists: async (): Promise<boolean> => Promise.reject(new Error('read failed')),
      },
    };
    const loaded = await valueOfOp(loadProject('/p', 'packages', broken));
    expect(loaded.packageJSON).toStrictEqual({ name: '@acme/root' });
    await expect(valueOfOp(airlockPlacementOf(loaded, broken))).resolves.toStrictEqual(
      ROOT_AIRLOCKS,
    );
    await expect(
      valueOfOp(readAirlockPlacement('/p', { name: '@acme/root' }, broken)),
    ).rejects.toThrow(/read failed/);
  });

  it('[APL-14] [regression] init prints the placement line after react and before kit', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"@acme/root"}',
        '/p/pnpm-workspace.yaml': "packages: ['libs/*']",
      },
    });
    const result = await valueOfOp(runInit('/p', world.ports, STYLE));
    const airlocksIndex = result.lines.findIndex((line) => line.startsWith('init: airlocks = '));
    const reactIndex = result.lines.findIndex((line) => line.startsWith('init: react = '));
    const kitIndex = result.lines.findIndex((line) => line.startsWith('init: kit = '));
    expect(result.lines[airlocksIndex]).toBe(
      'init: airlocks = libs/airlocks as @acme/airlocks (evidence: pnpm-workspace.yaml; to keep them in airlocks set "better-effect".init.layout to single-app)',
    );
    expect(airlocksIndex).toBeGreaterThan(reactIndex);
    expect(airlocksIndex).toBeLessThan(kitIndex);
  });

  it('[APL-15] [regression] init lines cover a single app, an unlinked library and a library without a name', () => {
    expect(airlocksLine(ROOT_AIRLOCKS)).toBe(
      'init: airlocks = airlocks (evidence: single-app layout)',
    );
    expect(
      airlocksLine({
        kind: 'library',
        folder: 'libs/airlocks',
        moduleFolder: 'libs/airlocks/src',
        policiesFile: 'libs/airlocks/src/policies.ts',
        evidence: 'nx.json',
        name: '@acme/airlocks',
        isLinked: false,
        packages: [],
      }),
    ).toBe(
      'init: airlocks = libs/airlocks as @acme/airlocks (evidence: nx.json; no workspace pattern covers it, so files import it by relative path)',
    );
    expect(
      airlocksLine({
        kind: 'library',
        folder: 'libs/airlocks',
        moduleFolder: 'libs/airlocks/src',
        policiesFile: 'libs/airlocks/src/policies.ts',
        evidence: 'an existing airlocks package',
        name: undefined,
        isLinked: false,
        packages: [],
      }),
    ).toBe(
      'init: airlocks = libs/airlocks (evidence: an existing airlocks package; its package.json has no valid name, so files import it by relative path)',
    );
  });

  it('[APL-16] [regression] placement uses the root, workspace, unscoped and fallback names', () => {
    expect(chooseAirlockPlacement(facts({ manifest: { name: '@acme/root' } }))).toMatchObject({
      name: '@acme/airlocks',
    });
    expect(
      chooseAirlockPlacement(
        facts({
          manifest: { name: 'acme' },
          packages: [{ folder: 'apps/a', name: '@team/a', isApp: true }],
        }),
      ),
    ).toMatchObject({ name: '@team/airlocks' });
    expect(chooseAirlockPlacement(facts({ manifest: { name: 'acme' } }))).toMatchObject({
      name: '@acme/airlocks',
    });
    expect(chooseAirlockPlacement(facts({ manifest: { name: '@bad?/root' } }))).toMatchObject({
      name: '@workspace/airlocks',
    });
  });

  it('[APL-17] [regression] pnpm package patterns support block and flow forms with comments', () => {
    expect(
      workspacePatterns({ name: 'root' }, 'packages:\n  - "apps/*" # apps\n  - libs/*\n'),
    ).toStrictEqual(['apps/*', 'libs/*']);
    expect(workspacePatterns({}, "packages: ['apps/*', 'libs/*']\n")).toStrictEqual([
      'apps/*',
      'libs/*',
    ]);
  });

  it('[APL-18] [regression] missing and skipped package folders do not become workspace packages', async () => {
    const world = fakeWorld({
      files: { '/p/apps/api/package.json': '{}', '/p/node_modules/dep/package.json': '{}' },
    });
    await expect(
      valueOfOp(readWorkspacePackages('/p', ['apps/*', 'node_modules/*'], world.ports)),
    ).resolves.toStrictEqual([{ folder: 'apps/api', name: undefined, isApp: true }]);
    const dir = await makeProject({ 'apps/api/package.json': '{}' });
    await expect(
      valueOfOp(readWorkspacePackages(dir, ['packages/*'], realPorts)),
    ).resolves.toStrictEqual([]);
  });

  it('[APL-19] [regression] literal and wildcard starts find the same app exactly once', async () => {
    for (const [pattern, folder] of [
      ['apps/*', 'apps/web'],
      ['apps/web', 'apps/web'],
      ['apps/we*', 'apps/web'],
      ['apps/w?b', 'apps/web'],
      ['apps/*/', 'apps/web'],
      ['*/*', 'apps/web'],
      ['**', 'apps/web'],
      ['apps/**', 'apps/group/web'],
      ['./app/**/', 'app/group/web'],
    ] as const) {
      const files = { '/p/package.json': '{}', [`/p/${folder}/package.json`]: '{"name":"web"}' };
      const world = fakeWorld({ files });
      const packages = await valueOfOp(readWorkspacePackages('/p', [pattern], world.ports));
      expect(packages, pattern).toStrictEqual([{ folder, name: 'web', isApp: true }]);
    }
    const dir = await makeProject({ 'apps/group/web/package.json': '{"name":"web"}' });
    await expect(valueOfOp(readWorkspacePackages(dir, ['**'], realPorts))).resolves.toStrictEqual([
      { folder: 'apps/group/web', name: 'web', isApp: true },
    ]);
  });

  it('[APL-20] [regression] pnpm block and flow lists preserve all entries across comments', () => {
    for (const text of [
      'packages:\n  - apps/*\n  - libs/*\n',
      'packages:\n- apps/*\n- libs/*\n',
      'packages:\n  - apps/*\n# comment\n  - libs/*\nsettings:\n  - ignored',
      'packages: [\r\n  \'apps/*\', # apps\r\n  "libs/*",\r\n] # end',
      'packages: # folders\n  [apps/*,\n   libs/*]\n',
      'packages:\n\n    - apps/*\n    - libs/*\n',
    ]) {
      expect(workspacePatterns({}, text), text).toStrictEqual(['apps/*', 'libs/*']);
    }
    expect(workspacePatterns({}, "packages: ['a # b/*', 'libs,one/*']")).toStrictEqual([
      'a # b/*',
      'libs,one/*',
    ]);
  });

  it('[APL-21] [regression] placement never writes a wildcard directory or an app prefix', () => {
    for (const patterns of [['packages/*/*'], ['packages/w?b/**'], ['./apps/*/'], ['*/libs/*']]) {
      expect(chooseAirlockPlacement(facts({ files: [], patterns }))).toMatchObject({
        folder: 'libs/airlocks',
        isLinked: false,
      });
    }
    expect(
      chooseAirlockPlacement(
        facts({ files: [], patterns: ['packages/*/*', './apps/*/', './team/libs/**/'] }),
      ),
    ).toMatchObject({ folder: 'team/libs/airlocks', isLinked: true });
    expect(
      chooseAirlockPlacement(facts({ patterns: ['./libs/*/', '!./libs/airlocks/'] })),
    ).toMatchObject({ folder: 'libs/airlocks', isLinked: false });
    expect(chooseAirlockPlacement(facts({ patterns: ['*/*'] }))).toMatchObject({
      folder: 'libs/airlocks',
      isLinked: true,
    });
  });

  it('[APL-22] [regression] discovery and linking agree for normalized literals and exclusions', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{}',
        '/p/team/airlocks/package.json': '{"name":"@team/doors"}',
        '/p/apps/web/package.json': '{"name":"web"}',
        '/p/apps/no/package.json': '{}',
        '/p/apps/dist/hidden/package.json': '{}',
        '/p/.private/package.json': '{}',
      },
    });
    const workspaces = ['./team/airlocks/', 'apps/**', 'apps/web', '!./apps/no/', '.private'];
    const placement = await valueOfOp(readAirlockPlacement('/p', { workspaces }, world.ports));
    expect(placement).toMatchObject({
      folder: 'team/airlocks',
      name: '@team/doors',
      isLinked: true,
    });
    if (placement.kind !== 'library') return;
    expect(placement.packages).toStrictEqual([
      { folder: 'apps/web', name: 'web', isApp: true },
      { folder: 'team/airlocks', name: '@team/doors', isApp: false },
    ]);
  });

  it('[APL-23] [regression] init reports the actual unnamed package selected from disk', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"workspaces":["libs/airlocks"]}',
        '/p/libs/airlocks/package.json': '{}',
      },
    });
    const result = await valueOfOp(runInit('/p', world.ports, STYLE));
    expect(result.lines).toContain(
      'init: airlocks = libs/airlocks (evidence: an existing airlocks package; its package.json has no valid name, so files import it by relative path)',
    );
  });

  it('[APL-24] [regression] malformed or unsupported pnpm lists give no partial patterns and name the line', async () => {
    for (const body of [
      '[libs/*',
      '&folders [libs/*]',
      '\n  - libs/*\n  - {bad: true}',
      '[libs/*]\npackages: [apps/*]',
    ]) {
      const text = `# workspace\npackages: ${body}`;
      expect(workspacePatterns({ workspaces: ['libs/*'] }, text)).toStrictEqual([]);
      const world = fakeWorld({
        files: { '/p/package.json': '{}', '/p/pnpm-workspace.yaml': text },
      });
      const result = await valueOfOp(runInit('/p', world.ports, STYLE));
      expect(result.lines).toContain(
        'init: pnpm-workspace.yaml:2: invalid or unsupported packages list',
      );
    }
  });

  it('[APL-25] invalid pnpm entries discard the entire list and report its header once', () => {
    for (const body of [
      '[libs/*, pattern: apps/*]',
      '\n  - libs/*\n  - pattern: apps/*',
      '\n  - libs/*\n  - - apps/*',
      '[libs/*, *folders]',
      '\n  - libs/*\n  - *folders',
    ]) {
      const problems: string[] = [];
      const patterns = workspacePatterns({}, `# header\r\npackages: ${body}`, problems);
      expect({ patterns, problems }, body).toStrictEqual({
        patterns: [],
        problems: ['pnpm-workspace.yaml:2: invalid or unsupported packages list'],
      });
    }
  });

  it('[APL-26] an empty quoted entry does not invalidate later patterns', () => {
    for (const text of ["packages: ['', 'libs/*']", 'packages:\n - ""\n - libs/*']) {
      const problems: string[] = [];
      expect(workspacePatterns({}, text, problems)).toStrictEqual(['libs/*']);
      expect(problems).toStrictEqual([]);
    }
  });

  it('[APL-27] denied root listing fails direct reads and init, with a convenience fallback', async () => {
    const world = fakeWorld({
      files: { '/p/package.json': '{"workspaces":["apps/*","libs/*"]}' },
    });
    const target = await valueOfOp(loadProject('/p', 'packages', world.ports));
    const denied = Object.assign(new Error('listing denied'), { code: 'EACCES' });
    const ports = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        list: async (path: string) =>
          path === '/p/airlocks' ? Promise.reject(denied) : world.ports.fs.list(path),
      },
    };
    await expect(valueOfOp(readAirlockPlacement('/p', target.packageJSON, ports))).rejects.toThrow(
      /listing denied/,
    );
    await expect(valueOfOp(runInit('/p', ports, STYLE))).rejects.toThrow(/listing denied/);
    await expect(valueOfOp(airlockPlacementOf(target, ports))).resolves.toStrictEqual(
      ROOT_AIRLOCKS,
    );
  });

  it('[APL-28] overlapping starts list each prefix once and visit deeper packages', async () => {
    for (const patterns of [
      ['apps/**', 'apps/web'],
      ['apps/web', 'apps/**'],
      ['**', 'apps/*'],
    ]) {
      const world = fakeWorld({
        files: { '/p/apps/web/package.json': '{}', '/p/apps/web/sub/package.json': '{}' },
      });
      const calls: string[] = [];
      const ports = {
        ...world.ports,
        fs: {
          ...world.ports.fs,
          list: async (path: string) => {
            calls.push(path);
            return world.ports.fs.list(path);
          },
        },
      };
      const packages = await valueOfOp(readWorkspacePackages('/p', patterns, ports));
      expect(packages.map((item) => item.folder)).toStrictEqual(['apps/web', 'apps/web/sub']);
      expect(calls).toStrictEqual([...new Set(calls)]);
    }
  });

  it('[APL-29] invalid names cannot supply a scope or a linked package', () => {
    for (const name of ['.', '..', '.hidden', '_hidden', '@team/..', '@../doors']) {
      const placement = chooseAirlockPlacement(
        facts({
          packages: [{ folder: 'libs/airlocks', name, isApp: false }],
        }),
      );
      expect(placement).toMatchObject({
        folder: 'libs/airlocks',
        name: undefined,
        isLinked: false,
      });
      expect(airlocksLine(placement)).toBe(
        'init: airlocks = libs/airlocks (evidence: an existing airlocks package; its package.json has no valid name, so files import it by relative path)',
      );
      expect(chooseAirlockPlacement(facts({ manifest: { name } }))).toMatchObject({
        name: '@workspace/airlocks',
      });
    }
    for (const name of ['doors', '@team/doors']) {
      expect(
        chooseAirlockPlacement(
          facts({
            packages: [{ folder: 'libs/airlocks', name, isApp: false }],
          }),
        ),
      ).toMatchObject({ name, isLinked: true });
    }
  });

  it('[APL-30] [regression] a covered existing package links by its own name and an invalid name only turns linking off', () => {
    const placementOf = (name: string | undefined): AirlockPlacement =>
      chooseAirlockPlacement(
        facts({
          patterns: ['libs/*', 'tools/*'],
          packages: [{ folder: 'tools/airlocks', name, isApp: false }],
        }),
      );
    const linked = placementOf('@team/doors');
    expect(linked).toStrictEqual({
      kind: 'library',
      folder: 'tools/airlocks',
      moduleFolder: 'tools/airlocks/src',
      policiesFile: 'tools/airlocks/src/policies.ts',
      evidence: 'an existing airlocks package',
      name: '@team/doors',
      isLinked: true,
      packages: [{ folder: 'tools/airlocks', name: '@team/doors', isApp: false }],
    });
    for (const name of [undefined, '.hidden']) {
      expect(placementOf(name), String(name)).toStrictEqual({
        ...linked,
        name: undefined,
        isLinked: false,
        packages: [{ folder: 'tools/airlocks', name, isApp: false }],
      });
    }
  });
});

describe('airlock placement with dot patterns and two airlocks packages', () => {
  it('[APL-31] [regression] patterns that start with ./ skip the app folder and link the library', async () => {
    const world = fakeWorld({
      files: { '/p/package.json': '{}', '/p/apps/api/package.json': '{"name":"@acme/api"}' },
    });
    const manifest = { name: '@acme/root', workspaces: ['./apps/*', './packages/*'] };
    const placement = await valueOfOp(readAirlockPlacement('/p', manifest, world.ports));
    expect(
      placement.kind === 'library'
        ? { folder: placement.folder, isLinked: placement.isLinked }
        : placement,
    ).toStrictEqual({ folder: 'packages/airlocks', isLinked: true });
  });

  it('[APL-32] [regression] the first of two airlocks packages in path order wins in each run', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{}',
        '/p/tools/airlocks/package.json': '{"name":"@team/tools-doors"}',
        '/p/libs/airlocks/package.json': '{"name":"@team/libs-doors"}',
      },
    });
    for (const workspaces of [
      ['libs/*', 'tools/*'],
      ['tools/*', 'libs/*'],
    ]) {
      for (const run of [1, 2]) {
        const placement = await valueOfOp(readAirlockPlacement('/p', { workspaces }, world.ports));
        expect(
          placement.kind === 'library'
            ? { folder: placement.folder, name: placement.name }
            : placement,
          `${workspaces.join()} run ${run}`,
        ).toStrictEqual({ folder: 'libs/airlocks', name: '@team/libs-doors' });
      }
    }
  });
});
