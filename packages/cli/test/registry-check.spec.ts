import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import {
  REGISTRY_CHECK_DEFAULTS,
  PERMISSIVE_LICENCES,
  checkAddList,
} from '../src/registry-check.ts';
import type {
  RegistryCheckOptions,
  RegistryClient,
  RegistryFinding,
} from '../src/registry-check.ts';
import { OTEL_API_RANGE, ZOD_RANGE } from '../src/deps-types.ts';
import { THIRD_PARTY_ADDITIONS, planDependencies } from '../src/deps.ts';
import { valueOfOp } from './support/op-value.ts';
import { cleanupProjects, makeProject, projectInfo } from './support/project.ts';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const RELEASED_NOW = new Date(NOW).toISOString();
const ALLOWED = PERMISSIVE_LICENCES.join(', ');
const originalFetch = globalThis.fetch;

interface VersionFacts {
  readonly version: string;
  readonly releasedAt?: string;
  readonly [field: string]: unknown;
}

interface Packument {
  readonly versions: Record<string, unknown>;
  readonly time: Record<string, string>;
}

function packumentOf(versionsFacts: readonly VersionFacts[]): Packument {
  const versions: Record<string, unknown> = {};
  const time: Record<string, string> = {};
  for (const { version, releasedAt, ...facts } of versionsFacts) {
    versions[version] = facts;
    time[version] = releasedAt ?? RELEASED_NOW;
  }
  return { versions, time };
}

function oldRelease(age: number): VersionFacts {
  return { version: '1.0.0', license: 'MIT', releasedAt: new Date(NOW - age).toISOString() };
}

function withTimeKeys(packument: Packument, keys: readonly string[]): Packument {
  for (const key of keys) {
    packument.time[key] = RELEASED_NOW;
  }
  return packument;
}

function fakeClient(answers: Readonly<Record<string, unknown>>): {
  readonly client: RegistryClient;
  readonly asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    client: {
      packument: async (name) => {
        asked.push(name);
        const answer = answers[name];
        return answer instanceof Error ? await Promise.reject(answer) : answer;
      },
    },
  };
}

function finding(
  name: string,
  version: string | undefined,
  rule: RegistryFinding['rule'],
  message: string,
): RegistryFinding {
  return { name, version, rule, message };
}

async function check(
  answers: Readonly<Record<string, unknown>>,
  options: RegistryCheckOptions,
): Promise<{ readonly findings: readonly RegistryFinding[]; readonly asked: readonly string[] }> {
  const { client, asked } = fakeClient(answers);
  const findings = await valueOfOp(checkAddList(client, options));
  return { findings, asked };
}

beforeAll(() => {
  globalThis.fetch = async () => await Promise.reject(new Error('network in a unit test'));
});

afterAll(async () => {
  globalThis.fetch = originalFetch;
  await cleanupProjects();
});

describe('registry check', () => {
  it('[RCK-403-01] [regression] uses the permissive licences and maintenance window', () => {
    expect(PERMISSIVE_LICENCES).toStrictEqual([
      'MIT',
      'Apache-2.0',
      'BSD-2-Clause',
      'BSD-3-Clause',
      'ISC',
    ]);
    expect(REGISTRY_CHECK_DEFAULTS.maintainedWithin).toBe(31_536_000_000);
  });

  it('[RCK-403-02] checks the real third party list by default', async () => {
    const { findings, asked } = await check(
      {
        zod: packumentOf([{ version: '4.6.7', license: 'MIT' }]),
        '@opentelemetry/api': packumentOf([{ version: '1.10.0', license: 'Apache-2.0' }]),
      },
      { now: NOW },
    );
    expect(asked).toStrictEqual(['@opentelemetry/api', 'zod']);
    expect(THIRD_PARTY_ADDITIONS).toStrictEqual({
      zod: ZOD_RANGE,
      '@opentelemetry/api': OTEL_API_RANGE,
    });
    expect(findings).toStrictEqual([]);
  });

  it('[RCK-403-03] checks the third party package that dependency planning adds', async () => {
    const dir = await makeProject({
      'package.json': JSON.stringify({
        name: 'registry-check-fixture',
        version: '1.0.0',
        dependencies: {},
      }),
    });
    const plan = planDependencies(
      await projectInfo(dir),
      [{ specifier: 'zod', production: true }],
      { kind: 'registry' },
      { install: false },
    );
    const added = plan.changes.filter((change) => change.action === 'added');
    const thirdParty = added.filter((change) => !change.name.startsWith('@better-effect/'));
    expect(thirdParty).not.toHaveLength(0);
    for (const change of thirdParty) {
      expect(Object.hasOwn(THIRD_PARTY_ADDITIONS, change.name)).toBe(true);
      expect(THIRD_PARTY_ADDITIONS[change.name]).toBe(change.spec);
    }
  });

  it.each([
    ['MIT', 'MIT', []],
    ['a compound allowed licence', 'Apache-2.0 AND BSD-3-Clause', []],
    [
      'a disallowed licence',
      'BlueOak-1.0.0',
      [
        finding(
          'sample',
          '1.0.0',
          'licence',
          `sample@1.0.0 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
        ),
      ],
    ],
    [
      'an alternative with a disallowed branch',
      'MIT OR GPL-3.0-only',
      [
        finding(
          'sample',
          '1.0.0',
          'licence',
          `sample@1.0.0 declares the licence MIT OR GPL-3.0-only; allowed: ${ALLOWED}`,
        ),
      ],
    ],
    [
      'no declared licence',
      undefined,
      [
        finding(
          'sample',
          '1.0.0',
          'licence',
          `sample@1.0.0 declares no licence; allowed: ${ALLOWED}`,
        ),
      ],
    ],
  ])('[RCK-403-04] %s is checked against the allowed list', async (_title, license, expected) => {
    const facts = license === undefined ? {} : { license };
    const { findings } = await check(
      { sample: packumentOf([{ version: '1.0.0', ...facts }]) },
      { now: NOW, additions: { sample: '1.0.0' } },
    );
    expect(findings).toStrictEqual(expected);
  });

  it.each([
    [
      'at the maintenance boundary',
      packumentOf([oldRelease(REGISTRY_CHECK_DEFAULTS.maintainedWithin)]),
      [],
    ],
    [
      'one millisecond beyond the maintenance boundary',
      packumentOf([oldRelease(REGISTRY_CHECK_DEFAULTS.maintainedWithin + 1)]),
      [
        finding(
          'sample',
          undefined,
          'maintained',
          'sample was last released on 2025-11-30, more than 365 days before the check',
        ),
      ],
    ],
    [
      'a recent prerelease is the newest release, the resolved version is old',
      packumentOf([
        oldRelease(REGISTRY_CHECK_DEFAULTS.maintainedWithin + 1),
        { version: '1.1.0-beta.1', license: 'MIT' },
      ]),
      [],
    ],
    [
      'recent modified and created times, the newest release is old',
      withTimeKeys(packumentOf([oldRelease(REGISTRY_CHECK_DEFAULTS.maintainedWithin + 1)]), [
        'modified',
        'created',
      ]),
      [
        finding(
          'sample',
          undefined,
          'maintained',
          'sample was last released on 2025-11-30, more than 365 days before the check',
        ),
      ],
    ],
  ])('[RCK-403-05] %s passes or fails maintenance', async (_title, packument, expected) => {
    const { findings } = await check(
      { sample: packument },
      { now: NOW, additions: { sample: '1.0.0' } },
    );
    expect(findings).toStrictEqual(expected);
  });

  it('[RCK-403-06] reports the resolved version deprecation text', async () => {
    const { findings } = await check(
      {
        sample: packumentOf([
          { version: '1.0.0', license: 'MIT', deprecated: 'use other-pkg instead' },
        ]),
      },
      { now: NOW, additions: { sample: '1.0.0' } },
    );
    expect(findings).toStrictEqual([
      finding('sample', '1.0.0', 'deprecated', 'sample@1.0.0 is deprecated: use other-pkg instead'),
    ]);
  });

  it.each([
    [
      'a direct Effect dependency',
      'dependencies',
      { effect: '3.0.0' },
      [
        finding(
          'sample',
          '1.0.0',
          'effect-dependency',
          'sample@1.0.0 lists effect in dependencies',
        ),
      ],
    ],
    [
      'an optional Effect peer',
      'peerDependencies',
      { '@effect/platform': '1.0.0' },
      [
        finding(
          'sample',
          '1.0.0',
          'effect-dependency',
          'sample@1.0.0 lists @effect/platform in peerDependencies',
        ),
      ],
    ],
    ['a look alike dependency', 'dependencies', { effectful: '1.0.0' }, []],
  ])('[RCK-403-07] reports %s', async (_title, field, dependencies, expected) => {
    const { findings } = await check(
      {
        sample: packumentOf([
          {
            version: '1.0.0',
            license: 'MIT',
            [field]: dependencies,
            peerDependenciesMeta: { '@effect/platform': { optional: true } },
          },
        ]),
      },
      { now: NOW, additions: { sample: '1.0.0' } },
    );
    expect(findings).toStrictEqual(expected);
  });

  it.each([
    [
      'a disallowed highest stable version in a range',
      'a-range',
      '^4.6.7',
      [
        { version: '4.6.7', license: 'MIT' },
        { version: '4.8.0', license: 'BlueOak-1.0.0' },
        { version: '4.9.0-beta.1', license: 'MIT' },
        { version: '5.0.0', license: 'MIT' },
      ],
      [
        finding(
          'a-range',
          '4.8.0',
          'licence',
          `a-range@4.8.0 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
        ),
      ],
    ],
    [
      'an allowed highest stable version in a range',
      'a-range',
      '^4.6.7',
      [
        { version: '4.6.7', license: 'BlueOak-1.0.0' },
        { version: '4.8.0', license: 'MIT' },
        { version: '5.0.0', license: 'MIT' },
      ],
      [],
    ],
    [
      'an exact pin',
      'b-pin',
      '1.2.3',
      [
        { version: '1.2.3', license: 'MIT' },
        { version: '1.3.0', license: 'BlueOak-1.0.0' },
      ],
      [],
    ],
    [
      'a stable version with build metadata',
      'c-build',
      '^4.6.7',
      [{ version: '4.8.0+build.1', license: 'BlueOak-1.0.0' }],
      [
        finding(
          'c-build',
          '4.8.0+build.1',
          'licence',
          `c-build@4.8.0+build.1 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
        ),
      ],
    ],
  ])('[RCK-403-08] resolves %s', async (_title, name, spec, versions, expected) => {
    const { findings } = await check(
      { [name]: packumentOf(versions) },
      { now: NOW, additions: { [name]: spec } },
    );
    expect(findings).toStrictEqual(expected);
  });

  it.each([
    [
      'a rejected registry request',
      new Error('ECONNRESET'),
      'could not read a-pkg from the registry: ECONNRESET',
    ],
    [
      'a missing versions map',
      { time: {} },
      'the registry answer for a-pkg has no versions or no time map',
    ],
    [
      'a missing time map',
      { versions: { '1.0.0': { license: 'MIT' } } },
      'the registry answer for a-pkg has no versions or no time map',
    ],
    [
      'no matching published version',
      packumentOf([{ version: '2.0.0', license: 'MIT' }]),
      'no published version of a-pkg satisfies 1.0.0',
    ],
    [
      'an unreadable release date',
      { versions: { '1.0.0': { license: 'MIT' } }, time: { '1.0.0': 'not-a-date' } },
      'the registry answer for a-pkg has no readable release date for 1.0.0',
    ],
  ])('[RCK-403-09] continues after %s', async (_title, brokenAnswer, message) => {
    const { findings, asked } = await check(
      {
        'a-pkg': brokenAnswer,
        'b-pkg': packumentOf([{ version: '1.0.0', license: 'BlueOak-1.0.0' }]),
      },
      { now: NOW, additions: { 'a-pkg': '1.0.0', 'b-pkg': '1.0.0' } },
    );
    expect(asked).toStrictEqual(['a-pkg', 'b-pkg']);
    expect(findings).toStrictEqual([
      finding('a-pkg', undefined, 'registry', message),
      finding(
        'b-pkg',
        '1.0.0',
        'licence',
        `b-pkg@1.0.0 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
      ),
    ]);
  });

  it('[RCK-403-10] returns packages and findings in a stable order', async () => {
    const { findings, asked } = await check(
      {
        'z-pkg': packumentOf([
          {
            version: '1.0.0',
            license: 'BlueOak-1.0.0',
            deprecated: 'use new-pkg',
            dependencies: { effect: '3.0.0' },
            releasedAt: new Date(NOW - REGISTRY_CHECK_DEFAULTS.maintainedWithin - 1).toISOString(),
          },
        ]),
        'a-pkg': packumentOf([{ version: '1.0.0', license: 'BlueOak-1.0.0' }]),
      },
      { now: NOW, additions: { 'z-pkg': '1.0.0', 'a-pkg': '1.0.0' } },
    );
    expect(asked).toStrictEqual(['a-pkg', 'z-pkg']);
    expect(findings).toStrictEqual([
      finding(
        'a-pkg',
        '1.0.0',
        'licence',
        `a-pkg@1.0.0 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
      ),
      finding(
        'z-pkg',
        '1.0.0',
        'licence',
        `z-pkg@1.0.0 declares the licence BlueOak-1.0.0; allowed: ${ALLOWED}`,
      ),
      finding('z-pkg', '1.0.0', 'deprecated', 'z-pkg@1.0.0 is deprecated: use new-pkg'),
      finding('z-pkg', '1.0.0', 'effect-dependency', 'z-pkg@1.0.0 lists effect in dependencies'),
      finding(
        'z-pkg',
        undefined,
        'maintained',
        'z-pkg was last released on 2025-11-30, more than 365 days before the check',
      ),
    ]);
  });
});
