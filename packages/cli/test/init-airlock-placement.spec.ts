import { describe, expect, it } from '@rstest/core';
import { chooseAirlockPlacement, ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { airlocksLine, readAirlockPlacement } from '../src/init/placement.ts';
import type { AirlockPlacementFacts } from '../src/init/placement.ts';
import { readWorkspacePackages, workspacePatterns } from '../src/init/workspace-packages.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import { loadProject } from '../src/project.ts';

const facts = (overrides: Partial<AirlockPlacementFacts> = {}): AirlockPlacementFacts => ({
  layout: 'monorepo',
  manifest: { name: '@acme/root' },
  packages: [],
  files: ['nx.json'],
  patterns: ['apps/*', 'libs/*'],
  ...overrides,
});

describe('airlock placement', () => {
  it('[APL-01] nx.json with libs patterns gives libs/airlocks', () => {
    expect(chooseAirlockPlacement(facts())).toMatchObject({
      kind: 'library',
      folder: 'libs/airlocks',
      name: '@acme/airlocks',
      isLinked: true,
    });
  });

  it('[APL-02] pnpm packages gives packages/airlocks when apps comes first', () => {
    expect(
      chooseAirlockPlacement(
        facts({ files: ['pnpm-workspace.yaml'], patterns: ['apps/*', 'packages/*'] }),
      ),
    ).toMatchObject({ kind: 'library', folder: 'packages/airlocks' });
  });

  it('[APL-03] turbo with workspaces uses the first non-app pattern', () => {
    expect(
      chooseAirlockPlacement(facts({ files: ['turbo.json'], patterns: ['app/*', 'modules/*'] })),
    ).toMatchObject({ folder: 'modules/airlocks' });
  });

  it('[APL-04] workspaces packages are read', () => {
    expect(chooseAirlockPlacement(facts({ patterns: ['packages/*'] }))).toMatchObject({
      folder: 'packages/airlocks',
    });
  });

  it('[APL-05] nx with only packages patterns chooses packages/airlocks', () => {
    expect(chooseAirlockPlacement(facts({ patterns: ['packages/*'] }))).toMatchObject({
      folder: 'packages/airlocks',
    });
  });

  it('[APL-06] nx without patterns and apps-only workspaces choose an unlinked libs folder', () => {
    expect(chooseAirlockPlacement(facts({ patterns: [] }))).toMatchObject({
      folder: 'libs/airlocks',
      isLinked: false,
    });
  });

  it('[APL-07] single app uses the root placement', () => {
    expect(chooseAirlockPlacement(facts({ layout: 'single-app' }))).toStrictEqual(ROOT_AIRLOCKS);
  });

  it('[APL-08] existing airlocks package keeps its name and invalid names stay unlinked', () => {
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
  });

  it('[APL-09] an existing root airlocks folder stays in use', () => {
    expect(
      chooseAirlockPlacement(facts({ files: ['nx.json', 'airlocks/unknown.ts'] })),
    ).toStrictEqual({
      kind: 'app-folder',
      folder: 'airlocks',
      moduleFolder: 'airlocks',
      policiesFile: 'src/policies.ts',
      evidence: 'existing airlocks folder',
    });
  });

  it('[APL-10] single-app override wins in a monorepo', () => {
    expect(chooseAirlockPlacement(facts({ override: 'single-app' }))).toStrictEqual(ROOT_AIRLOCKS);
  });

  it('[APL-12] excluded patterns are ignored', () => {
    expect(chooseAirlockPlacement(facts({ patterns: ['!packages/*', 'libs/*'] }))).toMatchObject({
      folder: 'libs/airlocks',
    });
  });

  it('[APL-11] broken manifests and marker files resolve to their specified placements', async () => {
    const world = fakeWorld({
      files: {
        '/p/package.json': '{"name":"acme"}',
        '/p/pnpm-workspace.yaml': 'packages: [',
      },
    });
    await expect(
      valueOfOp(readAirlockPlacement('/p', { name: 'acme' }, world.ports)),
    ).resolves.toMatchObject({ kind: 'library', folder: 'libs/airlocks', name: '@acme/airlocks' });
  });

  it('[APL-13] a throwing placement port leaves loadProject on the root placement', async () => {
    const world = fakeWorld({ files: { '/p/package.json': '{}', '/p/nx.json': '{}' } });
    const broken = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        exists: async (): Promise<boolean> => Promise.reject(new Error('read failed')),
      },
    };
    await expect(valueOfOp(loadProject('/p', 'packages', broken))).resolves.toMatchObject({
      airlocks: ROOT_AIRLOCKS,
    });
  });

  it('[APL-14] the init line names the folder, package and evidence', () => {
    expect(
      airlocksLine({
        kind: 'library',
        folder: 'libs/airlocks',
        moduleFolder: 'libs/airlocks/src',
        policiesFile: 'libs/airlocks/src/policies.ts',
        evidence: 'nx.json',
        name: '@acme/airlocks',
        isLinked: true,
        packages: [],
      }),
    ).toContain('libs/airlocks as @acme/airlocks (evidence: nx.json');
  });

  it('[APL-15] init lines cover a single app, an unlinked library and a library without a name', () => {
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
        name: undefined,
        isLinked: false,
        packages: [],
      }),
    ).toBe('init: airlocks = libs/airlocks (evidence: nx.json; not linked)');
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
    ).toBe('init: airlocks = libs/airlocks as @acme/airlocks (evidence: nx.json; not linked)');
  });

  it('[APL-16] placement uses the root scope before workspace and fallback names', () => {
    expect(chooseAirlockPlacement(facts({ manifest: { name: '@acme/root' } }))).toMatchObject({
      name: '@acme/airlocks',
    });
  });

  it('[APL-17] pnpm package patterns support block and flow forms with comments', () => {
    expect(
      workspacePatterns({ name: 'root' }, 'packages:\n  - "apps/*" # apps\n  - libs/*\n'),
    ).toStrictEqual(['apps/*', 'libs/*']);
    expect(workspacePatterns({}, "packages: ['apps/*', 'libs/*']\n")).toStrictEqual([
      'apps/*',
      'libs/*',
    ]);
  });

  it('[APL-18] missing and skipped package folders do not become workspace packages', async () => {
    const world = fakeWorld({
      files: { '/p/apps/api/package.json': '{}', '/p/node_modules/dep/package.json': '{}' },
    });
    await expect(
      valueOfOp(readWorkspacePackages('/p', ['apps/*', 'node_modules/*'], world.ports)),
    ).resolves.toStrictEqual([{ folder: 'apps/api', name: undefined, isApp: true }]);
  });
});
