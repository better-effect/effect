import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_BARE } from '@better-effect/zf-harness-contract';
import type { HarnessProfile, LoginPointer } from '@better-effect/zf-harness-contract';
import { step } from '@better-effect/zf-harness-contract/otel';
import type { OtelTarget, SetupError } from '@better-effect/zf-harness-contract/otel';
import { loginMoves } from '../src/airlocks/profile-folder.ts';
import type { ProfileHome } from '../src/login-link.ts';
import {
  checkProfile,
  guardProfile,
  lookProfile,
  openProfile,
  PROFILE_CONFIG_FILE,
  writeProfile,
} from '../src/profile-home.ts';

const FAKE = 'fake login text';
const PRIVATE = 0o700;
const MODE_BITS = 0o777;
const homes: string[] = [];

function home(): string {
  const made = mkdtempSync(path.join(tmpdir(), 'profile-home-spec.'));
  homes.push(made);
  return made;
}

afterEach(() => {
  for (const made of homes.splice(0)) rmSync(made, { recursive: true, force: true });
});

function profileOf(pointer: LoginPointer, problem?: string): HarnessProfile {
  return {
    variable: 'KIT_HOME',
    pointer,
    bare: NO_BARE,
    login: ['kit', 'login'],
    telemetryKept: (text) => text.includes('kept'),
    prepare: () => op('kit-prepare')(async () => Promise.resolve(problem)),
  };
}

function linkTo(file: string): HarnessProfile {
  return profileOf({ kind: 'link', name: 'auth.json', file });
}

function targetOf(good: boolean): OtelTarget {
  const file = (env: Readonly<Record<string, string | undefined>>): string =>
    path.join(env['KIT_HOME'] ?? '', PROFILE_CONFIG_FILE);
  return {
    id: 'kit',
    displayName: 'Kit',
    detect: () => op('kit-detect')(async () => Promise.resolve(true)),
    enable: (setup) => step(setup.system.writeText(file(setup.env), 'kept')),
    check: (setup) =>
      op('kit-check')(async () => {
        if (good) setup.report.pass('Kit');
        else setup.report.fail('Kit: not set');
        return Promise.resolve();
      }),
    disable: () => op('kit-disable')(async () => Promise.resolve()),
  };
}

function place(): { readonly base: string; readonly folder: string; readonly auth: string } {
  const base = home();
  const auth = path.join(base, 'person', 'auth.json');
  mkdirSync(path.dirname(auth));
  writeFileSync(auth, FAKE);
  return { base, folder: path.join(base, 'director', 'profiles', 'kit'), auth };
}

async function messageOf(folder: string): Promise<string> {
  const result = await run(guardProfile(folder));
  return result.kind === 'failure' ? result.error.message : result.kind;
}

describe('profile home: unit tests generated from this BDD description: Given a temp home of the director and a fake login file of a person, When the director opens and writes the profile home of a harness, Then the folder is made with mode 0700 and the login is a link that follows a replaced file (PFH-01), a login of the profile itself stays (PFH-02), a missing login file makes no link until the login is there (PFH-03), a pointer by a variable makes no file (PFH-04), a folder that is a link, a file or open to others is refused and nothing is written (PFH-05), the telemetry goes into the profile with the problem of the prepare step as the answer (PFH-06), a telemetry check that fails is a failure (PFH-07), a relative login path gives a link with the absolute path (PFH-08), and the check of a profile names a missing folder, a failed or skipped check and a damaged block, and writes nothing (PFH-09), and a relative folder or a config with a marker that has no partner is refused before any write (PFH-10), and a config that is there but cannot be read is not replaced (PFH-11), and the link of the director goes when the login of the person is gone, but no other link does (PFH-12), and when the home of the login changes the link follows it or goes, a link that the director cannot prove is refused with its path, and the login of the profile itself is never a target (PFH-13), and a link that was put in place of the config of the profile is replaced and never written through (PFH-14)', () => {
  it('[PFH-01] the folder is private and the login is a link that follows a replaced file (valid)', async () => {
    const { folder, auth } = place();
    expect((await run(openProfile({ folder, profile: linkTo(auth) }))).kind).toBe('ok');
    expect(lstatSync(folder).mode & MODE_BITS).toBe(PRIVATE);
    expect(lstatSync(path.dirname(folder)).mode & MODE_BITS).toBe(PRIVATE);
    const link = path.join(folder, 'auth.json');
    expect(readlinkSync(link)).toBe(auth);
    writeFileSync(`${auth}.next`, 'newer');
    renameSync(`${auth}.next`, auth);
    expect((await run(openProfile({ folder, profile: linkTo(auth) }))).kind).toBe('ok');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(link, 'utf8')).toBe('newer');
  });

  it('[PFH-02] a login that the profile owns is not replaced (exceptional)', async () => {
    const { folder, auth } = place();
    mkdirSync(folder, { recursive: true, mode: PRIVATE });
    const own = path.join(folder, 'auth.json');
    writeFileSync(own, 'own');
    expect((await run(openProfile({ folder, profile: linkTo(auth) }))).kind).toBe('ok');
    expect(lstatSync(own).isFile()).toBe(true);
    expect(readFileSync(own, 'utf8')).toBe('own');
    expect(readFileSync(auth, 'utf8')).toBe(FAKE);
  });

  it('[PFH-03] a missing login makes no link, and the link comes with the login (invalid, valid)', async () => {
    const { base, folder, auth } = place();
    const absent = path.join(base, 'nobody.json');
    expect((await run(openProfile({ folder, profile: linkTo(absent) }))).kind).toBe('ok');
    const link = path.join(folder, 'auth.json');
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    expect((await run(openProfile({ folder, profile: linkTo(auth) }))).kind).toBe('ok');
    expect(readlinkSync(link)).toBe(auth);
  });

  it('[PFH-04] a pointer by a variable makes no file in the profile (valid)', async () => {
    const { folder, auth } = place();
    const profile = profileOf({ kind: 'variable', variable: 'KIT_AUTH', file: auth });
    expect((await run(openProfile({ folder, profile }))).kind).toBe('ok');
    expect(existsSync(path.join(folder, 'auth.json'))).toBe(false);
  });

  it('[PFH-05] a folder that is a link, a file or open to others is refused (invalid)', async () => {
    const { base, folder, auth } = place();
    const parent = path.dirname(folder);
    mkdirSync(parent, { recursive: true, mode: PRIVATE });
    expect(await messageOf(folder)).toBe('ok');
    symlinkSync(path.join(base, 'person'), folder);
    expect(await messageOf(folder)).toContain('is a symbolic link');
    expect((await run(openProfile({ folder, profile: linkTo(auth) }))).kind).toBe('failure');
    rmSync(folder);
    writeFileSync(folder, '');
    expect(await messageOf(folder)).toContain('is no folder');
    rmSync(folder);
    mkdirSync(folder);
    chmodSync(folder, 0o755);
    expect(await messageOf(folder)).toContain('needs mode 0700');
    chmodSync(folder, PRIVATE);
    chmodSync(parent, 0o755);
    expect(await messageOf(folder)).toContain(`${parent} is open to other users`);
    expect(existsSync(path.join(folder, 'auth.json'))).toBe(false);
  });

  it('[PFH-06] the telemetry goes into the profile, and the problem of the prepare step is the answer (valid)', async () => {
    const { base, folder, auth } = place();
    const input = { folder, target: targetOf(true), env: {}, userHome: base, now: 0, cwd: base };
    const pointer = { kind: 'link', name: 'auth.json', file: auth } as const;
    const good = await run(writeProfile({ ...input, profile: profileOf(pointer) }));
    expect(good).toStrictEqual({ kind: 'ok', value: undefined });
    expect(readFileSync(path.join(folder, PROFILE_CONFIG_FILE), 'utf8')).toBe('kept');
    const warned = await run(writeProfile({ ...input, profile: profileOf(pointer, 'no list') }));
    expect(warned).toStrictEqual({ kind: 'ok', value: 'no list' });
  });

  it('[PFH-07] a telemetry check that fails is a failure with its line (invalid)', async () => {
    const { base, folder, auth } = place();
    const result = await run(
      writeProfile({
        folder,
        profile: linkTo(auth),
        target: targetOf(false),
        env: {},
        userHome: base,
        now: 0,
        cwd: base,
      }),
    );
    expect(result.kind === 'failure' ? result.error.message : '').toBe('FAIL Kit: not set');
  });

  it('[PFH-08] a relative login path gives a link with the absolute path, and a second open keeps it (valid, exceptional)', async () => {
    const { folder, auth } = place();
    const profile = linkTo(path.relative(process.cwd(), auth));
    const link = path.join(folder, 'auth.json');
    const opened = async () => (await run(openProfile({ folder, profile }))).kind;
    expect([await opened(), await opened()]).toStrictEqual(['ok', 'ok']);
    expect(readlinkSync(link)).toBe(auth);
    expect(readFileSync(link, 'utf8')).toBe(FAKE);
    rmSync(link);
    symlinkSync(path.relative(folder, auth), link);
    expect(await opened()).toBe('ok');
    expect(readFileSync(link, 'utf8')).toBe(FAKE);
  });

  it('[PFH-09] the check of a profile names what is wrong and writes nothing (valid, invalid, exceptional)', async () => {
    const { folder, auth } = place();
    const input = { folder, profile: linkTo(auth), target: targetOf(true) };
    const problem = async (over: Partial<typeof input> = {}) => {
      const result = await run(checkProfile({ ...input, ...over }));
      return result.kind === 'ok' ? result.value : result.kind;
    };
    expect(await problem()).toBe('the profile folder is missing');
    expect(existsSync(folder)).toBe(false);
    mkdirSync(folder, { recursive: true, mode: PRIVATE });
    expect(await problem()).toBe('the telemetry block is damaged');
    const config = path.join(folder, PROFILE_CONFIG_FILE);
    writeFileSync(config, 'kept');
    expect(await problem()).toBeUndefined();
    expect(await problem({ target: targetOf(false) })).toBe('FAIL Kit: not set');
    const skips: OtelTarget = {
      ...targetOf(true),
      check: (setup) =>
        op('kit-skip')(async () => {
          setup.report.skip('Kit is not installed');
          return Promise.resolve();
        }),
    };
    expect(await problem({ target: skips })).toBe('SKIP Kit is not installed');
    writeFileSync(config, '# >>> better-effect otel\nkept');
    expect(await problem()).toBe('failure');
    writeFileSync(config, 'other');
    expect(await problem()).toBe('the telemetry block is damaged');
    expect(readFileSync(config, 'utf8')).toBe('other');
    chmodSync(folder, 0o755);
    expect(await problem()).toBe('failure');
  });

  it('[PFH-10] a relative folder and a config with a lost marker are refused with no write (invalid, exceptional)', async () => {
    const { base, folder, auth } = place();
    expect(await messageOf('profiles/kit')).toContain('is no absolute path');
    mkdirSync(folder, { recursive: true, mode: PRIVATE });
    const config = path.join(folder, PROFILE_CONFIG_FILE);
    const broken = '# >>> better-effect otel (pnpm setup-otel)\n[otel]\n[mine]\na = 1\n';
    writeFileSync(config, broken);
    const input = { folder, target: targetOf(true), env: {}, userHome: base, now: 0, cwd: base };
    const result = await run(writeProfile({ ...input, profile: linkTo(auth) }));
    expect(result.kind === 'failure' ? result.error.message : '').toContain(
      `${config} is left as it is`,
    );
    expect(readFileSync(config, 'utf8')).toBe(broken);
  });

  it('[PFH-11] a config that is a folder or cannot be read is not replaced (invalid, exceptional)', async () => {
    const { base, folder, auth } = place();
    const config = path.join(folder, PROFILE_CONFIG_FILE);
    mkdirSync(config, { recursive: true, mode: PRIVATE });
    const input = { folder, target: targetOf(true), env: {}, userHome: base, now: 0, cwd: base };
    const kindOf = async () => (await run(writeProfile({ ...input, profile: linkTo(auth) }))).kind;
    expect(await kindOf()).toBe('failure');
    expect(lstatSync(config).isDirectory()).toBe(true);
    rmSync(config, { recursive: true });
    writeFileSync(config, 'mine');
    if (process.getuid?.() === 0) return;
    chmodSync(config, 0o000);
    expect(await kindOf()).toBe('failure');
    chmodSync(config, 0o600);
    expect(readFileSync(config, 'utf8')).toBe('mine');
  });

  it('[PFH-12] the link goes when its login is gone, a link to another file is refused and an own login stays (invalid, exceptional)', async () => {
    const { base, folder, auth } = place();
    const link = path.join(folder, 'auth.json');
    const open = async () => (await run(openProfile({ folder, profile: linkTo(auth) }))).kind;
    expect(await open()).toBe('ok');
    rmSync(auth);
    expect(await open()).toBe('ok');
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    const other = path.join(base, 'other.json');
    symlinkSync(other, link);
    expect(await open()).toBe('failure');
    expect(readlinkSync(link)).toBe(other);
    rmSync(link);
    writeFileSync(link, 'own');
    expect(await open()).toBe('ok');
    expect(readFileSync(link, 'utf8')).toBe('own');
  });

  it('[PFH-13] a link to the login of an earlier home follows the new home or goes, and an unknown link is refused (valid, invalid, exceptional)', async () => {
    const { base, folder, auth } = place();
    const link = path.join(folder, 'auth.json');
    const next = path.join(base, 'next', 'auth.json');
    const at = (file: string) => ({ folder, profile: linkTo(file) });
    const why = async (file: string, act: (home: ProfileHome) => Op<unknown, SetupError>) => {
      const result = await run(act(at(file)));
      return result.kind === 'failure' ? result.error.message : result.kind;
    };
    expect(await why(auth, openProfile)).toBe('ok');
    expect([loginMoves(at(auth)), loginMoves(at(next))]).toStrictEqual([ok(false), ok(true)]);
    expect(await why(next, lookProfile)).toBe('ok');
    expect(readlinkSync(link)).toBe(auth);
    expect(await why(next, openProfile)).toBe('ok');
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
    symlinkSync(auth, link);
    expect(await why(next, openProfile)).toContain(`${link} does not point at ${next}`);
    rmSync(link);
    mkdirSync(path.dirname(next));
    writeFileSync(next, FAKE);
    await run(openProfile(at(auth)));
    expect(await why(next, openProfile)).toBe('ok');
    expect(readlinkSync(link)).toBe(next);
    expect(await why(link, openProfile)).toContain('the one of the profile itself');
    symlinkSync(folder, path.join(base, 'alias'));
    expect(await why(path.join(base, 'alias', 'auth.json'), openProfile)).toContain('itself');
    expect(readlinkSync(link)).toBe(next);
    rmSync(link);
    symlinkSync(auth, link);
    for (const act of [lookProfile, openProfile]) {
      expect(await why(next, act)).toContain(`${link} does not point at ${next}`);
    }
    expect(readlinkSync(link)).toBe(auth);
    expect(readFileSync(auth, 'utf8')).toBe(FAKE);
  });

  it('[PFH-14] a link in place of the profile config is replaced, and its target stays as it was (exceptional)', async () => {
    const { base, folder, auth } = place();
    mkdirSync(folder, { recursive: true, mode: PRIVATE });
    const config = path.join(folder, PROFILE_CONFIG_FILE);
    const outside = path.join(base, 'person', PROFILE_CONFIG_FILE);
    writeFileSync(outside, 'mine');
    symlinkSync(outside, config);
    const input = { folder, target: targetOf(true), env: {}, userHome: base, now: 0, cwd: base };
    expect((await run(writeProfile({ ...input, profile: linkTo(auth) }))).kind).toBe('ok');
    expect(lstatSync(config).isFile()).toBe(true);
    expect(readFileSync(outside, 'utf8')).toBe('mine');
  });
});
