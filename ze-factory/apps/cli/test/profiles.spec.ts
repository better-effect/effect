import { ok } from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { fakeExec, fakeFiles, sampleAnswer, sampleConfig } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { parseFlags } from '../src/flags.ts';
import {
  PROFILE_LOGIN_EVENT,
  PROFILE_PROBLEM_EVENT,
  PROFILE_READY_EVENT,
} from '../src/profiles.ts';
import { CONFIG_FILE, HARNESS_RULES, started, STUB_RUN, textsOf } from './support/start-rig.ts';

const FAKE = 'fake login text';
const homes: string[] = [];

function home(): string {
  const made = mkdtempSync(path.join(tmpdir(), 'profiles-spec.'));
  homes.push(made);
  mkdirSync(path.join(made, 'person', '.codex'), { recursive: true });
  writeFileSync(path.join(made, 'person', '.codex', 'auth.json'), FAKE);
  return made;
}

afterEach(() => {
  for (const made of homes.splice(0)) rmSync(made, { recursive: true, force: true });
});

const NO_LOGIN: ExecRule = {
  match: ['codex', 'login', 'status'],
  output: { code: 1, stderr: 'Not logged in' },
};
const NO_SKILLS: ExecRule = { match: ['codex', 'debug', 'prompt-input'], output: { stdout: '[]' } };
const CODEX_LINE = { harness: 'codex', model: 'gpt-6-luna', workers: 1 } as const;

function begin(
  over: {
    readonly base?: string;
    readonly profiles?: unknown;
    readonly rules?: readonly ExecRule[];
    readonly args?: readonly string[];
    readonly restart?: number;
    readonly env?: Readonly<Record<string, string>>;
  } = {},
) {
  const base = over.base ?? home();
  const config = { ...sampleConfig(), ...('profiles' in over ? { profiles: over.profiles } : {}) };
  const exec = fakeExec([...(over.rules ?? []), NO_SKILLS, ...HARNESS_RULES]);
  const answer = sampleAnswer({ lines: [CODEX_LINE] });
  const files = fakeFiles({
    texts: textsOf({ [CONFIG_FILE]: JSON.stringify(config) }),
    answer: JSON.stringify(answer),
  });
  const run = started([...STUB_RUN, ...(over.args ?? [])], ['go'], {
    exec,
    files,
    env: { AGENT_DIRECTOR_HOME: path.join(base, 'director'), ...over.env },
    userHome: path.join(base, 'person'),
    ...(over.restart === undefined ? {} : { restart: over.restart }),
  });
  return { base, folder: path.join(base, 'director', 'profiles', 'codex'), exec, run };
}

const ON = { harnesses: ['codex'] };

function eventsOf(lines: readonly string[]): readonly string[] {
  return lines.filter((line) => line.includes('"profile-'));
}

describe('profile homes: unit tests generated from this BDD description: Given a config with and without harnesses in profiles, temp homes and a fake login, When the start or the login entry runs, Then the key decodes to a list or names itself when it is wrong (PRF-01), a start with no profile makes no folder and asks Codex with no home (PRF-02), a start with a logged-in profile makes the profile, writes the telemetry there, points at the login and starts in it (PRF-03), a missing login stops the start with the login entry and logs its event, but not a restart (PRF-04), a harness with no profile or an unknown one is a usage error (PRF-05), an open profile folder stops the start (PRF-06), a dry run makes nothing (PRF-07), the login entry prints the command and runs nothing (PRF-08), a wrong login word is refused (PRF-09), a first dry run asks no program in the missing profile and takes the login from the store that the profile will point at and logs no event (PRF-10), the setup command skips each harness with a profile (PRF-11), and an isolation that is not complete is a warning and an event (PRF-12), and a relative home of the director gives an absolute profile home to the folder, the probes, the session and the login entry (PRF-13), and a changed home of the login is never answered by the old link: a dry run asks outside the profile and an unknown link stops the start with its path (PRF-14), and a dry run with an unchanged home asks the profile that is there (PRF-15)', () => {
  it('[PRF-01] the key profiles decodes to a list, and a wrong value names the key (valid, invalid)', () => {
    const decoded = (profiles: unknown) =>
      decodeConfig(JSON.stringify({ ...sampleConfig(), profiles }));
    const list = (profiles: unknown) => {
      const found = decoded(profiles);
      return found.kind === 'ok' ? found.value.profiles : found.kind;
    };
    expect(list({ harnesses: ['codex', 'grok'] })).toStrictEqual({ harnesses: ['codex', 'grok'] });
    expect(list({})).toStrictEqual({ harnesses: [] });
    for (const harnesses of [['codex', 'codex'], [1], 'codex', {}, ['Not A Name'], null]) {
      const found = decoded({ harnesses });
      expect(found.kind === 'failure' ? found.error.message : '').toBe(
        'the config file has no valid profiles.harnesses',
      );
    }
    expect(list([])).toBe('failure');
    expect(list(null)).toBe('failure');
    const shipped = readFileSync(path.join(import.meta.dirname, '../../../config/ze-factory.json'));
    const real = decodeConfig(shipped.toString('utf8'));
    expect(real.kind === 'ok' ? real.value.profiles : real.kind).toStrictEqual({ harnesses: [] });
  });

  it('[PRF-02] a start with no profile makes no folder and names no home (valid)', async () => {
    const { base, exec, run } = begin();
    const { result, files } = await run;
    expect(result.kind === 'ok' ? result.value.kind : result.kind).toBe('go');
    ok(result.kind === 'ok');
    ok(result.value.kind === 'go');
    const codex = result.value.harnesses.find((each) => each.id === 'codex');
    expect(codex?.session.startEnv('m')).toStrictEqual({});
    expect(codex?.session.bare.discover).toBeTypeOf('function');
    expect(existsSync(path.join(base, 'director', 'profiles'))).toBe(false);
    expect(exec.calls.some((call) => call.env?.['CODEX_HOME'] !== undefined)).toBe(false);
    expect(eventsOf(files.events)).toStrictEqual([]);
  });

  it('[PRF-03] a logged-in profile is made, gets the telemetry and the pointer, and is the home of the start (valid)', async () => {
    const { base, folder, exec, run } = begin({ profiles: ON });
    const { result, files } = await run;
    expect(result.kind === 'ok' ? result.value.kind : result.kind).toBe('go');
    ok(result.kind === 'ok');
    ok(result.value.kind === 'go');
    const codex = result.value.harnesses.find((each) => each.id === 'codex');
    expect(codex?.session.startEnv('m')).toStrictEqual({ CODEX_HOME: folder });
    expect(codex?.session.bare.discover).toBeUndefined();
    expect(readFileSync(path.join(folder, 'config.toml'), 'utf8')).toContain('[otel]');
    expect(lstatSync(path.join(folder, 'auth.json')).isSymbolicLink()).toBe(true);
    const status = exec.calls.find((call) => call.args.join(' ') === 'login status');
    expect(status?.env).toStrictEqual({ CODEX_HOME: folder });
    expect(existsSync(path.join(base, 'person', '.codex', 'config.toml'))).toBe(false);
    const events = eventsOf(files.events);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain(`"event":"${PROFILE_READY_EVENT}","detail":{"harness":"codex"}`);
    expect(JSON.stringify([files.events, exec.calls])).not.toContain(FAKE);
  });

  it('[PRF-04] a missing login stops the start with the login entry, and a restart goes on (invalid, exceptional)', async () => {
    const { result, files } = await begin({ profiles: ON, rules: [NO_LOGIN] }).run;
    expect(result.kind === 'failure' ? result.error : undefined).toMatchObject({
      name: 'CheckFailed',
      message: 'codex has no subscription login in its profile',
      fix: 'pnpm contribute --login codex',
    });
    expect(eventsOf(files.events)[0]).toContain(PROFILE_LOGIN_EVENT);
    const again = await begin({ profiles: ON, rules: [NO_LOGIN], restart: 1 }).run;
    expect(JSON.stringify(again.result)).not.toContain('no subscription login in its profile');
  });

  it('[PRF-05] a harness with no profile support or an unknown one is a usage error (invalid)', async () => {
    for (const [id, why] of [
      ['claude', 'which has no profile support'],
      ['ghost', 'which is not registered'],
    ] as const) {
      const { result } = await begin({ profiles: { harnesses: [id] } }).run;
      expect(result.kind === 'failure' ? result.error : undefined).toMatchObject({
        name: 'UsageError',
        message: `profiles.harnesses names ${id}, ${why}`,
      });
    }
  });

  it('[PRF-06] a profile folder that is open to others stops the start (invalid)', async () => {
    const base = home();
    const folder = path.join(base, 'director', 'profiles', 'codex');
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    chmodSync(folder, 0o755);
    const { result } = await begin({ base, profiles: ON }).run;
    expect(result.kind === 'failure' ? result.error : undefined).toMatchObject({
      name: 'CheckFailed',
      check: 'codex profile',
    });
    expect(existsSync(path.join(folder, 'config.toml'))).toBe(false);
  });

  it('[PRF-07] a dry run makes no profile (exceptional)', async () => {
    const { base, run } = begin({ profiles: ON, args: ['--dry-run'] });
    const { prompter } = await run;
    expect(prompter.said.join('\n')).toContain('would be made');
    expect(existsSync(path.join(base, 'director'))).toBe(false);
  });

  it('[PRF-08] the login entry prints the command with the profile home and runs nothing (valid, invalid)', async () => {
    const { folder, exec, run } = begin();
    await run;
    const before = exec.calls.length;
    const base = path.dirname(path.dirname(path.dirname(folder)));
    const env = { AGENT_DIRECTOR_HOME: path.join(base, 'director') };
    const over = { env, exec, userHome: path.join(base, 'person') };
    const codex = await started(['--login', 'codex'], [], over);
    expect(codex.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 0 } });
    expect(codex.prompter.said).toContain(`  CODEX_HOME='${folder}' codex login`);
    const grok = await started(['--login', 'grok'], [], over);
    const auth = path.join(base, 'person', '.grok', 'auth.json');
    const grokHome = path.join(base, 'director', 'profiles', 'grok');
    expect(grok.prompter.said).toContain(
      `  GROK_HOME='${grokHome}' GROK_AUTH_PATH='${auth}' grok login`,
    );
    const claude = await started(['--login', 'claude'], [], over);
    expect(claude.result.kind === 'failure' ? claude.result.error : undefined).toMatchObject({
      name: 'UsageError',
      message: '--login needs one of: codex, grok',
    });
    expect(exec.calls).toHaveLength(before);
  });

  it('[PRF-09] a wrong login word, a second mode or a run flag is refused (invalid)', () => {
    expect(parseFlags(['--login', 'codex']).kind).toBe('ok');
    for (const args of [
      ['--login'],
      ['--login', 'Not A Name'],
      ['--login', 'codex', '--status'],
      ['--login', 'codex', '--once'],
    ]) {
      expect(parseFlags(args).kind).toBe('failure');
    }
  });

  it('[PRF-10] a first dry run finds the login by its store and runs nothing in the missing folder (valid, invalid)', async () => {
    const { base, folder, exec, run } = begin({ profiles: ON, args: ['--dry-run'] });
    const { result, prompter, files } = await run;
    expect(result.kind).toBe('ok');
    expect(eventsOf(files.events)).toStrictEqual([]);
    expect(prompter.said.join('\n')).not.toContain('--login codex');
    expect(exec.calls.some((call) => call.args.join(' ') === 'login status')).toBe(true);
    expect(exec.calls.some((call) => call.env?.['CODEX_HOME'] === folder)).toBe(false);
    expect(existsSync(path.join(base, 'director'))).toBe(false);
    const bare = home();
    rmSync(path.join(bare, 'person', '.codex', 'auth.json'));
    const absent = begin({ base: bare, profiles: ON, args: ['--dry-run'] });
    const { result: stopped, files: absentFiles } = await absent.run;
    expect(eventsOf(absentFiles.events)).toStrictEqual([]);
    expect(stopped.kind === 'failure' ? stopped.error : undefined).toMatchObject({
      message: 'codex has no subscription login in its profile',
    });
    expect(absent.exec.calls.some((call) => call.args.join(' ') === 'login status')).toBe(false);
  });

  it('[PRF-11] the setup command of the telemetry skips each harness with a profile (valid)', async () => {
    const red: ExecRule = {
      match: ['bash', 'telemetry.sh', '--check'],
      output: { code: 1, stdout: 'FAIL collector service is not running\n' },
    };
    const setup: ExecRule = { match: ['bash', 'telemetry.sh'], output: { stdout: '' } };
    const wordsOf = async (profiles: unknown) => {
      const { exec, run } = begin({ profiles, rules: [red, setup] });
      await run;
      return exec.calls
        .filter((call) => call.command === 'bash' && !call.args.includes('--check'))
        .map((call) => call.args);
    };
    expect(await wordsOf(ON)).toStrictEqual([['telemetry.sh', '--skip=codex']]);
    expect(await wordsOf({ harnesses: [] })).toStrictEqual([['telemetry.sh']]);
  });

  it('[PRF-12] a failed skill listing is a warning and an event, and the start goes on (exceptional)', async () => {
    const lost: ExecRule = { match: ['codex', 'debug', 'prompt-input'], output: { code: 2 } };
    const { result, files, prompter } = await begin({ profiles: ON, rules: [lost] }).run;
    expect(result.kind).toBe('ok');
    expect(prompter.said.join('\n')).toContain('are not listed');
    expect(eventsOf(files.events)[0]).toContain(`"event":"${PROFILE_PROBLEM_EVENT}"`);
  });

  it('[PRF-13] a relative home of the director gives an absolute profile home everywhere (exceptional)', async () => {
    const real = home();
    const { exec, run } = begin({ base: path.relative(process.cwd(), real), profiles: ON });
    const { result } = await run;
    expect(result.kind === 'ok' ? result.value.kind : result.kind).toBe('go');
    ok(result.kind === 'ok');
    ok(result.value.kind === 'go');
    const folder = path.join(real, 'director', 'profiles', 'codex');
    const codex = result.value.harnesses.find((each) => each.id === 'codex');
    expect(codex?.session.startEnv('m')).toStrictEqual({ CODEX_HOME: folder });
    const homesAsked = exec.calls.flatMap((call) => call.env?.['CODEX_HOME'] ?? []);
    expect(new Set(homesAsked)).toStrictEqual(new Set([folder]));
    expect(existsSync(path.join(folder, 'config.toml'))).toBe(true);
    const env = { AGENT_DIRECTOR_HOME: path.relative(process.cwd(), path.join(real, 'director')) };
    const login = await started(['--login', 'codex'], [], { env });
    expect(login.prompter.said).toContain(`  CODEX_HOME='${folder}' codex login`);
  });

  it('[PRF-14] after a change of CODEX_HOME the old link gives no login, and an unknown link stops the start (invalid, exceptional)', async () => {
    const base = home();
    const first = begin({ base, profiles: ON });
    expect((await first.run).result.kind).toBe('ok');
    const link = path.join(first.folder, 'auth.json');
    const moved = { base, profiles: ON, env: { CODEX_HOME: path.join(base, 'next') } };
    const dry = begin({ ...moved, args: ['--dry-run'] });
    const seen = (await dry.run).result;
    expect(seen.kind === 'failure' ? seen.error : undefined).toMatchObject({
      message: 'codex has no subscription login in its profile',
    });
    expect(dry.exec.calls.some((call) => call.args.join(' ') === 'login status')).toBe(false);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    const real = await begin({ ...moved, rules: [NO_LOGIN] }).run;
    expect(eventsOf(real.files.events).join('\n')).toContain(PROFILE_LOGIN_EVENT);
    expect(existsSync(link)).toBe(false);
    symlinkSync(path.join(base, 'person', '.codex', 'auth.json'), link);
    const stopped = await begin(moved).run;
    expect(stopped.result.kind === 'failure' ? stopped.result.error : undefined).toMatchObject({
      name: 'CheckFailed',
      check: 'codex profile',
    });
    const events = eventsOf(stopped.files.events).join('\n');
    expect(events).toContain(PROFILE_PROBLEM_EVENT);
    expect(events).toContain(link);
    unlinkSync(link);
  });

  it('[PRF-15] a dry run with an unchanged home asks the profile that is there, not the home of the person (valid)', async () => {
    const base = home();
    const first = begin({ base, profiles: ON });
    expect((await first.run).result.kind).toBe('ok');
    for (const env of [{}, { CODEX_HOME: path.join(base, 'person', '.codex') }]) {
      const dry = begin({ base, profiles: ON, args: ['--dry-run'], env });
      expect((await dry.run).result.kind).toBe('ok');
      const status = dry.exec.calls.find((call) => call.args.join(' ') === 'login status');
      expect(status?.env).toStrictEqual({ CODEX_HOME: first.folder });
    }
  });
});
