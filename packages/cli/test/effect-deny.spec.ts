import { spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { tmpdir } from 'node:os';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { runEffectDeny } from '../src/check/effect-deny.ts';
import type { EffectDenyInput, ReadResult } from '../src/check/effect-deny.ts';

const today = '2027-01-31';
const BUNDLE = path.resolve(import.meta.dirname, '../../../tools/gates/effect-deny.mjs');
const EFFECT_LOCK = [
  '---',
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      @effect/platform:',
  '        specifier: ^0.70.0',
  '        version: 0.70.0',
  '      foo:',
  '        specifier: ^1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  @effect/platform@0.70.0:',
  '    resolution: {integrity: sha512-x}',
  '  foo@1.0.0:',
  '    resolution: {integrity: sha512-x}',
  '  effect@3.10.0:',
  '    resolution: {integrity: sha512-x}',
  'snapshots:',
  '  @effect/platform@0.70.0: {}',
  '  foo@1.0.0:',
  '    dependencies:',
  '      effect: 3.10.0',
  '  effect@3.10.0: {}',
  '---',
  "lockfileVersion: '9.0'",
  'importers:',
  '  .: {}',
  'packages: {}',
  'snapshots: {}',
].join('\n');
const CLEAN_PNPM = [
  '---',
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      foo:',
  '        specifier: ^1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  foo@1.0.0:',
  '    resolution: {integrity: sha512-x}',
  'snapshots:',
  '  foo@1.0.0: {}',
  '---',
  "lockfileVersion: '9.0'",
  'importers:',
  '  .: {}',
  'packages: {}',
  'snapshots: {}',
].join('\n');
const ED_ERROR = (chain: string): string =>
  `effect-deny: ERROR ${chain} is an Effect package (ST-46, C-05). Remove the package that pulls it in, or add an entry with a reason and an expiry date to your allow-list.`;
const ED_WARNING = (chain: string, until: string, reason: string): string =>
  `effect-deny: WARNING ${chain} is allowed by the allow-list until ${until}: ${reason}`;
const ENTRY_EFFECT = {
  name: 'effect',
  until: '2027-01-31',
  reason: 'migration of the billing service',
};
const ENTRY_PLATFORM = {
  name: '@effect/platform',
  until: '2027-01-31',
  reason: 'platform migration',
};

function memoryReader(
  files: Readonly<Record<string, string>>,
  unreadable?: Readonly<Record<string, string>>,
) {
  const calls: string[] = [];
  return {
    calls,
    read: (file: string): ReadResult => {
      calls.push(file);
      if (Object.hasOwn(unreadable ?? {}, file))
        return { kind: 'unreadable', code: unreadable?.[file] ?? 'EIO' };
      if (Object.hasOwn(files, file)) return { kind: 'text', text: files[file] ?? '' };
      return { kind: 'missing' };
    },
  };
}

function input(
  files: Readonly<Record<string, string>>,
  options: {
    readonly allowListPath?: string;
    readonly unreadable?: Readonly<Record<string, string>>;
  } = {},
): EffectDenyInput {
  return {
    cwd: '/repo',
    allowListPath: options.allowListPath,
    today,
    read: memoryReader(files, options.unreadable).read,
  };
}

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'effect-deny-'));
  dirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('cli/check/effect-deny', () => {
  it('[ED-01] reports direct and transitive Effect packages in chain order', () => {
    expect(runEffectDeny(input({ '/repo/pnpm-lock.yaml': EFFECT_LOCK }))).toEqual({
      code: ExitCode.FINDINGS,
      lines: [ED_ERROR('@effect/platform@0.70.0'), ED_ERROR('foo@1.0.0 > effect@3.10.0')],
    });
  });

  it.each([
    [
      'pnpm v9 with two documents',
      'pnpm-lock.yaml',
      CLEAN_PNPM,
      'effect-deny: no Effect package in pnpm-lock.yaml',
    ],
    [
      'npm v3',
      'package-lock.json',
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { foo: '^1.0.0' } },
          'node_modules/foo': { version: '1.0.0' },
        },
      }),
      'effect-deny: no Effect package in package-lock.json',
    ],
    [
      'yarn berry',
      'yarn.lock',
      '__metadata:\n  version: 8\n\n"foo@npm:1.0.0":\n  version: 1.0.0',
      'effect-deny: no Effect package in yarn.lock',
    ],
  ] as const)('[ED-02] accepts a recognised clean lockfile (%s)', (_kind, lockfile, text, line) => {
    expect(runEffectDeny(input({ [`/repo/${lockfile}`]: text }))).toEqual({
      code: ExitCode.OK,
      lines: [line],
    });
  });

  it('[ED-03] prints allowed warnings on every run while an unlisted package remains an error', () => {
    const run = input({
      '/repo/pnpm-lock.yaml': EFFECT_LOCK,
      '/repo/effect-allow-list.json': JSON.stringify([ENTRY_EFFECT]),
    });
    expect(runEffectDeny(run)).toEqual({
      code: ExitCode.FINDINGS,
      lines: [
        ED_ERROR('@effect/platform@0.70.0'),
        ED_WARNING('foo@1.0.0 > effect@3.10.0', today, ENTRY_EFFECT.reason),
      ],
    });
    expect(
      runEffectDeny(
        input({
          '/repo/pnpm-lock.yaml': EFFECT_LOCK,
          '/repo/effect-allow-list.json': JSON.stringify([ENTRY_EFFECT, ENTRY_PLATFORM]),
        }),
      ),
    ).toEqual({
      code: ExitCode.OK,
      lines: [
        ED_WARNING('@effect/platform@0.70.0', today, ENTRY_PLATFORM.reason),
        ED_WARNING('foo@1.0.0 > effect@3.10.0', today, ENTRY_EFFECT.reason),
      ],
    });
  });

  it('[ED-04] treats an expired entry as an error and a current entry as a warning', () => {
    const platform = { ...ENTRY_PLATFORM, until: '2027-01-30' };
    expect(
      runEffectDeny(
        input({
          '/repo/pnpm-lock.yaml': EFFECT_LOCK,
          '/repo/effect-allow-list.json': JSON.stringify([ENTRY_EFFECT, platform]),
        }),
      ),
    ).toEqual({
      code: ExitCode.FINDINGS,
      lines: [
        ED_WARNING('@effect/platform@0.70.0', '2027-01-30', platform.reason),
        'effect-deny: ERROR foo@1.0.0 > effect@3.10.0: the allow-list entry for effect expired on 2027-01-30. Remove the package, or set a new date and give a new reason.',
      ],
    });
  });

  it.each([
    [
      'malformed allow-list',
      {
        '/repo/pnpm-lock.yaml': EFFECT_LOCK,
        '/repo/effect-allow-list.json':
          '[{"name":"","until":"bad","reason":""},{"name":"effect","reason":"ok"}]',
      },
      undefined,
      [
        'effect-deny: effect-allow-list.json: entry 0: "name" must be a non-empty string',
        'effect-deny: effect-allow-list.json: entry 0: "until" must be a date YYYY-MM-DD, got "bad"',
        'effect-deny: effect-allow-list.json: entry 0: "reason" must be a non-empty string',
        'effect-deny: effect-allow-list.json: entry 1: "until" must be a date YYYY-MM-DD, got nothing',
      ],
    ],
    [
      'named allow-list missing',
      { '/repo/pnpm-lock.yaml': CLEAN_PNPM },
      'config/allow.json',
      ['effect-deny: allow-list config/allow.json (from EFFECT_ALLOW_LIST) does not exist'],
    ],
    [
      'named allow-list unreadable',
      { '/repo/pnpm-lock.yaml': CLEAN_PNPM },
      'config/allow.json',
      ['effect-deny: cannot read allow-list config/allow.json: EACCES'],
    ],
    [
      'default allow-list unreadable',
      { '/repo/pnpm-lock.yaml': CLEAN_PNPM },
      undefined,
      ['effect-deny: cannot read allow-list effect-allow-list.json: EACCES'],
    ],
    [
      'no lockfile',
      {},
      undefined,
      [
        'effect-deny: no lockfile in /repo (looked for pnpm-lock.yaml, package-lock.json, yarn.lock)',
      ],
    ],
    [
      'first lockfile unreadable',
      {},
      undefined,
      [
        'effect-deny: cannot read lockfile pnpm-lock.yaml: EISDIR, so it cannot prove the project is free of Effect packages',
      ],
    ],
  ] as const)(
    '[ED-05] fails closed on exceptional input (%s)',
    (kind, files, allowListPath, lines) => {
      let unreadable: Readonly<Record<string, string>> | undefined;
      if (kind === 'named allow-list unreadable' || kind === 'default allow-list unreadable') {
        unreadable = {
          '/repo/config/allow.json': 'EACCES',
          '/repo/effect-allow-list.json': 'EACCES',
        };
      } else if (kind === 'first lockfile unreadable') {
        unreadable = { '/repo/pnpm-lock.yaml': 'EISDIR' };
      }
      const reader = memoryReader(files, unreadable);
      expect(runEffectDeny({ cwd: '/repo', allowListPath, today, read: reader.read })).toEqual({
        code: ExitCode.USAGE,
        lines,
      });
    },
  );

  it('[ED-06] resolves default, relative and absolute allow-list paths without changing their diagnostic spelling', () => {
    const cases = [
      { allowListPath: undefined, expected: '/repo/effect-allow-list.json' },
      { allowListPath: '', expected: '/repo/effect-allow-list.json' },
      { allowListPath: 'config/allow.json', expected: '/repo/config/allow.json' },
      { allowListPath: '/tmp/allow.json', expected: '/tmp/allow.json' },
    ] as const;
    for (const { allowListPath, expected } of cases) {
      const reader = memoryReader({ '/repo/pnpm-lock.yaml': CLEAN_PNPM });
      runEffectDeny({ cwd: '/repo', allowListPath, today, read: reader.read });
      expect(reader.calls[0]).toBe(expected);
    }
  });

  it('[ED-07] checks only the first present lockfile in LOCKFILES order', () => {
    const reader = memoryReader({
      '/repo/effect-allow-list.json': '[]',
      '/repo/pnpm-lock.yaml': CLEAN_PNPM,
      '/repo/package-lock.json': '{',
      '/repo/yarn.lock': '__metadata:\n  version: 8',
    });
    expect(
      runEffectDeny({ cwd: '/repo', allowListPath: undefined, today, read: reader.read }),
    ).toEqual({
      code: ExitCode.OK,
      lines: ['effect-deny: no Effect package in pnpm-lock.yaml'],
    });
    expect(reader.calls).toEqual(['/repo/effect-allow-list.json', '/repo/pnpm-lock.yaml']);
  });

  it.each([
    ['package-lock.json', '{', 'not valid JSON', undefined],
    [
      'pnpm-lock.yaml',
      'hello world',
      'document 1 has no top-level lockfileVersion',
      '__metadata:\n  version: 8',
    ],
    [
      'yarn.lock',
      '__metadata:\n  version: 99',
      '__metadata version 99 is not supported (4 to 8)',
      undefined,
    ],
  ] as const)(
    '[ED-08] reports the reason for an invalid selected lockfile (%s)',
    (lockfile, text, reason, later) => {
      const reader = memoryReader({
        '/repo/effect-allow-list.json': '[]',
        [`/repo/${lockfile}`]: text,
        ...(later !== undefined ? { '/repo/yarn.lock': later } : {}),
      });
      expect(
        runEffectDeny({ cwd: '/repo', allowListPath: undefined, today, read: reader.read }),
      ).toEqual({
        code: ExitCode.USAGE,
        lines: [
          `effect-deny: cannot read lockfile ${lockfile}: ${reason}, so it cannot prove the project is free of Effect packages`,
        ],
      });
      expect(reader.calls).toEqual(['/repo/effect-allow-list.json', `/repo/${lockfile}`]);
    },
  );

  it('[ED-09] runs a copied committed bundle with plain node outside the checkout', () => {
    const gateDir = tempDir();
    const cwd = tempDir();
    const bundle = path.join(gateDir, 'effect-deny.mjs');
    copyFileSync(BUNDLE, bundle);
    writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), EFFECT_LOCK);
    const result = spawnSync(process.execPath, [bundle], {
      cwd,
      env: { PATH: process.env['PATH'] ?? '' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout.trimEnd().split('\n')).toEqual([
      ED_ERROR('@effect/platform@0.70.0'),
      ED_ERROR('foo@1.0.0 > effect@3.10.0'),
    ]);
  });

  it('[ED-10] runs the committed bundle from the repository root with no default allow-list', () => {
    const cwd = path.resolve(import.meta.dirname, '../../..');
    expect(() => lstatSync(path.join(cwd, 'effect-allow-list.json'))).toThrow();
    const result = spawnSync(process.execPath, [BUNDLE], {
      cwd,
      env: { PATH: process.env['PATH'] ?? '' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('effect-deny: no Effect package in pnpm-lock.yaml\n');
  });

  it('[ED-11] matches an npm alias by its real package name, not the alias', () => {
    const aliasLock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { local: 'npm:effect@3.10.0' } },
        'node_modules/local': { name: 'effect', version: '3.10.0' },
      },
    });
    expect(
      runEffectDeny(
        input({
          '/repo/package-lock.json': aliasLock,
          '/repo/effect-allow-list.json': JSON.stringify([ENTRY_EFFECT]),
        }),
      ),
    ).toEqual({
      code: ExitCode.OK,
      lines: [ED_WARNING('effect@3.10.0', today, ENTRY_EFFECT.reason)],
    });
    expect(
      runEffectDeny(
        input({
          '/repo/package-lock.json': aliasLock,
          '/repo/effect-allow-list.json': JSON.stringify([{ ...ENTRY_EFFECT, name: 'local' }]),
        }),
      ),
    ).toEqual({
      code: ExitCode.FINDINGS,
      lines: [ED_ERROR('effect@3.10.0')],
    });
  });

  it('[ED-12] reports an unreadable default allow-list directory', () => {
    const cwd = tempDir();
    writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), CLEAN_PNPM);
    const allowDir = path.join(cwd, 'effect-allow-list.json');
    mkdirSync(allowDir);
    const result = spawnSync(process.execPath, [BUNDLE], {
      cwd,
      env: { PATH: process.env['PATH'] ?? '' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stdout).toBe(
      'effect-deny: cannot read allow-list effect-allow-list.json: EISDIR\n',
    );
  });

  it('[ED-13] renders a line break in a reason as a visible escape in plain-node output', () => {
    const cwd = tempDir();
    writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), EFFECT_LOCK);
    writeFileSync(
      path.join(cwd, 'named.json'),
      JSON.stringify([
        { name: '@effect/platform', until: '9999-12-31', reason: 'migration\nbilling service' },
        { name: 'effect', until: '9999-12-31', reason: 'migration\nbilling service' },
      ]),
    );
    const result = spawnSync(process.execPath, [BUNDLE], {
      cwd,
      env: { PATH: process.env['PATH'] ?? '', EFFECT_ALLOW_LIST: 'named.json' },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trimEnd().split('\n')).toEqual([
      ED_WARNING('@effect/platform@0.70.0', '9999-12-31', 'migration\\u000abilling service'),
      ED_WARNING('foo@1.0.0 > effect@3.10.0', '9999-12-31', 'migration\\u000abilling service'),
    ]);
  });

  it('[ED-14] escapes a control character in a named allow-list path', () => {
    expect(
      runEffectDeny(
        input({ '/repo/pnpm-lock.yaml': CLEAN_PNPM }, { allowListPath: 'bad\tlist.json' }),
      ),
    ).toEqual({
      code: ExitCode.USAGE,
      lines: [
        'effect-deny: allow-list bad\\u0009list.json (from EFFECT_ALLOW_LIST) does not exist',
      ],
    });
  });

  it('[ED-15] reads input properties through a proxy once and in the declared order', () => {
    const seen: string[] = [];
    const base: EffectDenyInput = {
      cwd: '/repo',
      allowListPath: undefined,
      today,
      read: () => ({ kind: 'missing' }),
    };
    const proxied: EffectDenyInput = new Proxy(base, {
      get(target, property) {
        seen.push(String(property));
        if (property === 'cwd') return new URL('!');
        if (property === 'allowListPath') return target.allowListPath;
        if (property === 'today') return target.today;
        if (property === 'read') return target.read;
        return undefined;
      },
    });
    expect(runEffectDeny(proxied)).toEqual({
      code: ExitCode.USAGE,
      lines: ['effect-deny: input property "cwd" could not be read'],
    });
    expect(seen).toEqual(['cwd']);
  });

  it('[ED-16] reports the name of a throwing input getter without stringifying its value', () => {
    const hostile: EffectDenyInput = Object.defineProperty(
      {
        cwd: '/repo',
        allowListPath: undefined,
        today,
        read: (): ReadResult => ({ kind: 'missing' }),
      },
      'allowListPath',
      { get: () => new URL('!') },
    );
    expect(runEffectDeny(hostile)).toEqual({
      code: ExitCode.USAGE,
      lines: ['effect-deny: input property "allowListPath" could not be read'],
    });
  });

  it('[ED-17] snapshots changing input getters once before reading files', () => {
    const reads = { cwd: 0, allowListPath: 0, today: 0, read: 0 };
    const hostile: EffectDenyInput = Object.defineProperties(
      {
        cwd: '/repo',
        allowListPath: undefined,
        today,
        read: (): ReadResult => ({ kind: 'missing' }),
      },
      {
        cwd: { get: () => (++reads.cwd === 1 ? '/repo' : '/wrong') },
        allowListPath: { get: () => (++reads.allowListPath === 1 ? undefined : 'wrong') },
        today: { get: () => (++reads.today === 1 ? today : '1900-01-01') },
        read: {
          get: () => {
            reads.read += 1;
            if (reads.read !== 1) return () => ({ kind: 'missing' });
            const firstRead: EffectDenyInput['read'] = (file) =>
              file === '/repo/pnpm-lock.yaml'
                ? { kind: 'text', text: CLEAN_PNPM }
                : { kind: 'missing' };
            return firstRead;
          },
        },
      },
    );
    expect(runEffectDeny(hostile)).toEqual({
      code: ExitCode.OK,
      lines: ['effect-deny: no Effect package in pnpm-lock.yaml'],
    });
    expect(reads).toEqual({ cwd: 1, allowListPath: 1, today: 1, read: 1 });
  });
});
