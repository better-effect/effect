import { describe, expect, it } from '@rstest/core';
import { harnessContractCases } from '../src/testkit/cases.ts';
import type { KitCase, KitFixtures } from '../src/testkit/cases.ts';
import { fakeHarness, FAKE_VERSION } from '../src/testkit/fake.ts';
import type { HarnessFactory } from '../src/contract.ts';
import type { HarnessPlace, HarnessStartInput, SandboxSupport } from '../src/contract.ts';
import { addDirsOf, foldersOf, rootOf, rootWordsOf } from '../src/place.ts';

const FIXTURES: KitFixtures = {
  version: { outputs: {}, expected: FAKE_VERSION },
  logins: [{ outputs: {}, expected: 'subscription' }],
  otel: {
    seed: { '/home/kit/.pi/settings.json': '{\n  "theme": "dark"\n}\n' },
    records: [],
    lines: [],
    foreignServices: ['claude-code'],
  },
  clear: {
    marker: 'Work order octo/pi/pi-1@20261218T100000Z',
    cleared: ['Pi 1.0.0\n> '],
    leftover: ['> Work order octo/pi/pi-1@20261218T100000Z: read the file'],
    garbled: ['', ' \n'],
  },
};

const SPACED = '/kit/dir with space';

function withStart(
  sandbox: SandboxSupport,
  start: (input: HarnessStartInput) => readonly string[],
): HarnessFactory {
  return () => {
    const plain = fakeHarness('pi');
    return {
      ...plain,
      session: {
        ...plain.session,
        sandbox,
        startCommand: (input) => ['pi', ...start(input)],
      },
    };
  };
}

async function reasonsOf(cases: readonly KitCase[]): Promise<Readonly<Record<string, string>>> {
  const reasons: Record<string, string> = {};
  for (const each of cases) {
    const reason = await each.run();
    if (reason !== undefined) reasons[each.id] = reason;
  }
  return reasons;
}

async function failures(factory: HarnessFactory): Promise<Readonly<Record<string, string>>> {
  return reasonsOf(harnessContractCases(factory, FIXTURES));
}

const CONFINING: HarnessFactory = withStart('writes-confined', ({ model, place }) => [
  '-m',
  model,
  ...rootWordsOf(place, '--cwd'),
  ...addDirsOf(place),
]);

describe('kit place cases: unit tests generated from this BDD description: Given the contract kit and a plugin that builds its start command from a place with a root and writable folders, When the kit cases 24, 25 and 26 run, Then a plugin that names the root and each writable folder as whole words passes (HCK-17), a plugin that splits a path with a space or names a path that is not the root or a writable folder fails case 24 with the path (HCK-18), a confining plugin that leaves a writable folder out or gives the same command for another writable set fails case 25 (HCK-19), and a plugin that names a path for an empty writable set or a relative path fails case 26 (HCK-20); and the place helpers keep absolute paths only, without repeats (HCK-21)', () => {
  it('[HCK-17] a plugin that names the root and each writable folder as whole words passes the three place cases, and a plugin with no sandbox that ignores the place passes too (valid)', async () => {
    expect(await failures(CONFINING)).toStrictEqual({});
    expect(await failures(withStart('none', ({ model }) => ['-m', model]))).toStrictEqual({});
    expect(await failures(() => fakeHarness('pi'))).toStrictEqual({});
  });

  it('[HCK-18] a plugin that splits a path with a space or names a path that is not the root or a writable folder fails case 24 with the path (invalid)', async () => {
    const splitting = withStart('none', ({ model, place }) => [
      '-m',
      model,
      ...(place?.writable ?? [])
        .filter((folder) => folder.startsWith('/'))
        .flatMap((folder) => ['--add-dir', ...folder.split(' ')]),
    ]);
    expect(await failures(splitting)).toStrictEqual({
      'HC-pi-24':
        'the start command holds the path word "/kit/dir", which is neither the root nor a writable folder',
    });
    const foreign = withStart('none', ({ model }) => ['-m', model, '--add-dir', '/etc']);
    expect(await failures(foreign)).toStrictEqual({
      'HC-pi-24':
        'the start command holds the path word "/etc", which is neither the root nor a writable folder',
      'HC-pi-26':
        'the start command holds the path word "/etc" for an empty writable set, which is not the root',
    });
  });

  it('[HCK-19] a confining plugin that leaves a writable folder out, or gives the same command for another writable set, fails case 25 with its reason (invalid)', async () => {
    const leaving = withStart('writes-confined', ({ model, place }) => [
      '-m',
      model,
      ...(place?.writable ?? [])
        .filter((folder) => folder.startsWith('/'))
        .slice(0, 1)
        .flatMap((folder) => ['--add-dir', folder]),
    ]);
    expect(await failures(leaving)).toStrictEqual({
      'HC-pi-25': `the start command does not name the writable folder ${JSON.stringify(SPACED)}`,
    });
    const fixed = withStart('writes-confined', ({ model }) => [
      '-m',
      model,
      '--add-dir',
      '/kit/run',
      '--add-dir',
      SPACED,
    ]);
    expect(await failures(fixed)).toStrictEqual({
      'HC-pi-25': 'the start command does not change when the writable set changes',
      'HC-pi-26':
        'the start command holds the path word "/kit/run" for an empty writable set, which is not the root',
    });
  });

  it('[HCK-20] a plugin that names a path for an empty writable set, or lets a relative path through, fails case 26 with the path (invalid, exceptional)', async () => {
    const relative = withStart('none', ({ model, place }) => [
      '-m',
      model,
      ...(place === undefined ? [] : ['--cwd', place.root]),
    ]);
    expect(await failures(relative)).toStrictEqual({
      'HC-pi-26': 'the start command holds the relative path "kit/relative-root"',
    });
    const extra = withStart('none', ({ model, place }) => [
      '-m',
      model,
      ...(place === undefined ? [] : ['--add-dir', '/kit/extra']),
    ]);
    expect(await failures(extra)).toStrictEqual({
      'HC-pi-24':
        'the start command holds the path word "/kit/extra", which is neither the root nor a writable folder',
      'HC-pi-26':
        'the start command holds the path word "/kit/extra" for an empty writable set, which is not the root',
    });
  });

  it('[HCK-21] the place helpers keep absolute paths without repeats, give no root for a relative root and no folders without a place (valid, invalid, exceptional)', () => {
    const place: HarnessPlace = {
      root: '/kit/root',
      writable: ['/kit/run', 'relative/dir', '/kit/run', SPACED],
    };
    expect(rootOf(place)).toBe('/kit/root');
    expect(foldersOf(place)).toStrictEqual(['/kit/run', SPACED]);
    expect(addDirsOf(place)).toStrictEqual(['--add-dir', '/kit/run', '--add-dir', SPACED]);
    expect(rootOf({ root: 'kit/root', writable: [] })).toBeUndefined();
    expect(rootOf(undefined)).toBeUndefined();
    expect(rootWordsOf(place, '--cwd')).toStrictEqual(['--cwd', '/kit/root']);
    expect(rootWordsOf(place)).toStrictEqual(['/kit/root']);
    expect(rootWordsOf({ root: 'kit/root', writable: [] }, '--cwd')).toStrictEqual([]);
    expect(rootWordsOf(undefined)).toStrictEqual([]);
    expect(foldersOf(undefined)).toStrictEqual([]);
    expect(addDirsOf(undefined)).toStrictEqual([]);
  });
});
