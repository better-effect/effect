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

describe('kit place cases: unit tests generated from this BDD description: Given the contract kit and a plugin that builds its start command from a place with a root and writable folders, When the kit cases 23, 24, 25 and 26 run, Then a plugin that names the root and each writable folder as whole words passes (HCK-17), a plugin that splits a path with a space or names a path that is not the root or a writable folder fails case 23 with the path (HCK-18), a confining plugin that leaves a writable folder out or gives the same command for another writable set fails case 24 (HCK-19), and a plugin that names a path for an empty writable set or a relative path fails case 25 (HCK-20); a plugin that keeps a confining word, a writable folder or the same command for a place that is not confined fails case 26 (HCK-22), and the place helpers keep absolute paths only, without repeats (HCK-21); a plugin may carry a writable folder as a quoted string inside one config word, and a bare path joined into a word still fails (HCK-23)', () => {
  it('[HCK-17] a plugin that names the root and each writable folder as whole words passes the three place cases, and a plugin with no sandbox that ignores the place passes too (valid)', async () => {
    expect(await failures(CONFINING)).toStrictEqual({});
    expect(await failures(withStart('none', ({ model }) => ['-m', model]))).toStrictEqual({});
    expect(await failures(() => fakeHarness('pi'))).toStrictEqual({});
  });

  it('[HCK-18] a plugin that splits a path with a space or names a path that is not the root or a writable folder fails case 23 with the path (invalid)', async () => {
    const splitting = withStart('none', ({ model, place }) => [
      '-m',
      model,
      ...place.writable
        .filter((folder) => folder.startsWith('/'))
        .flatMap((folder) => ['--add-dir', ...folder.split(' ')]),
    ]);
    expect(await failures(splitting)).toStrictEqual({
      'HC-pi-23':
        'the start command holds the path word "/kit/dir", which is neither the root nor a writable folder',
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
    });
    const foreign = withStart('none', ({ model }) => ['-m', model, '--add-dir', '/etc']);
    expect(await failures(foreign)).toStrictEqual({
      'HC-pi-23':
        'the start command holds the path word "/etc", which is neither the root nor a writable folder',
      'HC-pi-25':
        'the start command holds the path word "/etc" for an empty writable set, which is not the root',
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
    });
  });

  it('[HCK-19] a confining plugin that leaves a writable folder out, or gives the same command for another writable set, fails case 24 with its reason (invalid)', async () => {
    const leaving = withStart('writes-confined', ({ model, place }) => [
      '-m',
      model,
      ...place.writable
        .filter((folder) => folder.startsWith('/'))
        .slice(0, 1)
        .flatMap((folder) => ['--add-dir', folder]),
    ]);
    expect(await failures(leaving)).toStrictEqual({
      'HC-pi-24': `the start command does not name the writable folder ${JSON.stringify(SPACED)}`,
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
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
      'HC-pi-24': 'the start command does not change when the writable set changes',
      'HC-pi-25':
        'the start command holds the path word "/kit/run" for an empty writable set, which is not the root',
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
    });
  });

  it('[HCK-20] a plugin that names a path for an empty writable set, or lets a relative path through, fails case 25 with the path (invalid, exceptional)', async () => {
    const relative = withStart('none', ({ model, place }) => ['-m', model, '--cwd', place.root]);
    expect(await failures(relative)).toStrictEqual({
      'HC-pi-25': 'the start command holds the relative path "kit/relative-root"',
    });
    const extra = withStart('none', ({ model }) => ['-m', model, '--add-dir', '/kit/extra']);
    expect(await failures(extra)).toStrictEqual({
      'HC-pi-23':
        'the start command holds the path word "/kit/extra", which is neither the root nor a writable folder',
      'HC-pi-25':
        'the start command holds the path word "/kit/extra" for an empty writable set, which is not the root',
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
    });
  });

  it('[HCK-22] a plugin that keeps a confining word, a writable folder or the same command for a place that is not confined fails case 26 with its reason, and a plugin that drops the root fails too (invalid)', async () => {
    expect(await failures(CONFINING)).toStrictEqual({});
    const keepsAddDir = withStart('none', ({ model, place }) => [
      '-m',
      model,
      '--add-dir',
      ...place.writable.slice(0, 0),
    ]);
    expect(await failures(keepsAddDir)).toStrictEqual({
      'HC-pi-26':
        'the start command holds the confining word --add-dir for a place that is not confined',
    });
    const keepsFolder = withStart('none', ({ model, place }) => [
      '-m',
      model,
      ...place.writable.filter((folder) => folder.startsWith('/')).slice(0, 1),
    ]);
    expect(await failures(keepsFolder)).toStrictEqual({
      'HC-pi-26': `the start command names the writable folder "/kit/run" for a place that is not confined`,
    });
    const alike = withStart('writes-confined', ({ model, place }) => [
      '-m',
      model,
      ...rootWordsOf(place, '--cwd'),
      '-x',
    ]);
    expect(await failures(alike)).toStrictEqual({
      'HC-pi-24': 'the start command does not name the writable folder "/kit/run"',
      'HC-pi-26': 'the start command does not change when the place is not confined',
    });
    const drops = withStart('none', ({ model, place }) =>
      place.confine ? ['-m', model, ...rootWordsOf(place, '--cwd')] : ['-m', model],
    );
    expect(await failures(drops)).toStrictEqual({
      'HC-pi-26': 'the start command drops the root for a place that is not confined',
    });
  });

  it('[HCK-23] a plugin that carries each writable folder as a quoted string inside one config word passes the place cases, and a plugin that joins the bare path into a word or leaves a folder out of the quoted words fails (valid, invalid)', async () => {
    const quoted = withStart('writes-confined', ({ model, place }) => [
      '-m',
      model,
      ...rootWordsOf(place, '--cwd'),
      ...(place.confine
        ? [
            '-c',
            `rules={${foldersOf(place)
              .map((folder) => `${JSON.stringify(folder)}="write"`)
              .join(', ')}}`,
          ]
        : []),
    ]);
    expect(await failures(quoted)).toStrictEqual({});
    const joined = withStart('writes-confined', ({ model, place }) => [
      '-m',
      model,
      ...rootWordsOf(place, '--cwd'),
      ...foldersOf(place).map((folder) => `--add-dir=${folder}`),
    ]);
    expect(await failures(joined)).toStrictEqual({
      'HC-pi-23': `the start command joins the path ${JSON.stringify(SPACED)} into the word ${JSON.stringify(`--add-dir=${SPACED}`)}`,
      'HC-pi-24': 'the start command does not name the writable folder "/kit/run"',
      'HC-pi-26': 'the start command does not change when the place is not confined',
    });
  });

  it('[HCK-21] the place helpers keep absolute paths without repeats, give no root for a relative root (valid, invalid, exceptional)', () => {
    const place: HarnessPlace = {
      root: '/kit/root',
      writable: ['/kit/run', 'relative/dir', '/kit/run', SPACED],
      confine: true,
    };
    expect(rootOf(place)).toBe('/kit/root');
    expect(foldersOf(place)).toStrictEqual(['/kit/run', SPACED]);
    expect(addDirsOf(place)).toStrictEqual(['--add-dir', '/kit/run', '--add-dir', SPACED]);
    expect(rootOf({ root: 'kit/root', writable: [], confine: true })).toBeUndefined();
    expect(rootWordsOf(place, '--cwd')).toStrictEqual(['--cwd', '/kit/root']);
    expect(rootWordsOf(place)).toStrictEqual(['/kit/root']);
    expect(rootWordsOf({ root: 'kit/root', writable: [], confine: true }, '--cwd')).toStrictEqual(
      [],
    );
  });
});
