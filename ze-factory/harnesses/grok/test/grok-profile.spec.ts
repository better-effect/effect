import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { err, ok, run, unreachable } from '@better-effect/kernel';
import { inProfile } from '@better-effect/zf-harness-contract';
import type { HarnessHost, HarnessPlugin } from '@better-effect/zf-harness-contract';
import { EXTRAS_END, parseToml, SetupError } from '@better-effect/zf-harness-contract/otel';
import { memorySessions, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { GROK_BARE_ENV } from '../src/bare.ts';
import { grokDenyWords } from '../src/deny-rules.ts';
import { grokHarness } from '../src/grok.ts';
import { grokSessionDirectory } from '../src/otel/session-directory.ts';
import { GROK_BLOCK, withGrokBlock, withoutGrokBlock } from '../src/otel/setup-grok.ts';
import { grokSources } from '../src/otel/usage.ts';
import { GROK_PROFILE_NOTICE, grokConfigText, grokExtrasOf } from '../src/profile.ts';

const HOME = '/home/kit';
const FOLDER = '/director/profiles/grok';
const CONFIG = `${FOLDER}/config.toml`;
const ROOT = `${HOME}/.agents/skills`;
const REPORT = JSON.stringify({
  skills: [
    { name: 'tdd', source: { type: 'user', path: `${ROOT}/tdd/SKILL.md` } },
    { name: 'linked', source: { type: 'user', path: `${ROOT}/pack/one/SKILL.md` } },
    { name: 'off', disabled: true, source: { type: 'user', path: `${ROOT}/off/SKILL.md` } },
    { name: 'repo', source: { type: 'project', path: '/main/.agents/skills/repo/SKILL.md' } },
    { name: 'bad', source: { type: 'user', path: `${ROOT}/a"b/SKILL.md` } },
    { name: 'none' },
  ],
  plugins: [
    { name: 'mine', scope: 'user', enabled: true },
    { name: 'sleeping', scope: 'user', enabled: false },
    { name: 'team', scope: 'project', enabled: true },
    { name: 'a"b', scope: 'user', enabled: true },
    { scope: 'user', enabled: true },
  ],
});
const EXTRAS = {
  dropped: 1,
  skillFolders: [ROOT, `${ROOT}/a"b`, `${ROOT}/pack/one`, `${ROOT}/tdd`],
  plugins: ['a"b', 'mine'],
};

function rig(output: Partial<ExecOutput> = {}, env: HarnessHost['env'] = {}) {
  const calls: ExecInput[] = [];
  const host: HarnessHost = {
    exec: (input) => {
      calls.push(input);
      return async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '', ...output }));
    },
    env,
    userHome: HOME,
    readText: () => async () => Promise.resolve(ok(undefined)),
    listedModels: () => [],
  };
  return { calls, plugin: inProfile(grokHarness, FOLDER)(host), outside: grokHarness(host) };
}

async function prepared(plugin: HarnessPlugin, seed: Readonly<Record<string, string>>) {
  const { profile } = plugin.session;
  if (profile === undefined) return unreachable('grok has no profile');
  const { setup, files } = memorySetup(seed, { env: { GROK_HOME: FOLDER } });
  const result = await run(profile.prepare({ setup, cwd: '/main' }));
  return { problem: result.kind === 'ok' ? result.value : result.kind, text: files.get(CONFIG) };
}

describe('grok profile: unit tests generated from this BDD description: Given a Grok plugin inside and outside a profile home of the director, When it starts, when the director prepares the profile and when the usage is read, Then a start in the profile names the profile home and the auth file of the person and keeps the bare variables and the deny words (GKH-01), a plugin outside a profile starts as before (GKH-02), the prepare step ignores the skills of ~/.agents/skills and turns off the enabled user plugins, leaves what belongs to the repo and names an item with no name as an isolation that is not complete (GKH-03), a second prepare gives the same text (GKH-04), a failed listing or an own table keeps the earlier config and names the reason (GKH-05), the telemetry goes to the profile (GKH-06), sessions are found in the profile and in the home of the person (GKH-07), and the kept test sees a removed or changed telemetry line (GKH-08), and a block with no closing marker leaves the file as it is (GKH-09), and a failed listing keeps the earlier list and a table that Grok put into the block (GKH-10), and a root key that Grok put into the telemetry block stays (GKH-11), an own dotted, inline or bracket definition of skills or plugins leaves the file as it is (GKH-12), a subtable that Grok put into the block stays (GKH-13), and each path is escaped (GKH-14), and a config that the director cannot rewrite without a loss stays as it is (GKH-15), while an indented key and each valid TOML shape in the telemetry block survive (GKH-16), and the live config changes only in the one write after a good listing, which keeps the earlier list as far as its folders are there (GKH-17)', () => {
  it('[GKH-01] a start in the profile has the home variable and the pointer to the login, and no key (valid)', () => {
    const { plugin, outside, calls } = rig();
    expect(plugin.session.startEnv('m')).toStrictEqual({
      ...GROK_BARE_ENV,
      GROK_HOME: FOLDER,
      GROK_AUTH_PATH: `${HOME}/.grok/auth.json`,
    });
    const own = rig({}, { GROK_HOME: '/own', GROK_AUTH_PATH: ' ' }).plugin;
    expect(own.session.startEnv('m')['GROK_AUTH_PATH']).toBe('/own/auth.json');
    const named = rig({}, { GROK_AUTH_PATH: '/named.json' }).plugin;
    expect(named.session.startEnv('m')['GROK_AUTH_PATH']).toBe('/named.json');
    const relative = rig({}, { GROK_HOME: 'own' }).plugin;
    expect(relative.session.startEnv('m')['GROK_AUTH_PATH']).toBe(path.resolve('own/auth.json'));
    expect(plugin.session.startEnv('m')['GROK_PROMPT_SUGGESTIONS']).toBe('false');
    const place = {
      root: '/main/.worktrees/one',
      writable: ['/main/.worktrees/one'],
      readOnly: ['/main'],
      confine: true,
      textReply: true,
    };
    const start = { model: 'm', slot: 's', place };
    expect(plugin.session.startCommand(start)).toStrictEqual(outside.session.startCommand(start));
    expect(plugin.session.startCommand(start)).toEqual(
      expect.arrayContaining([...grokDenyWords(place)]),
    );
    expect(grokDenyWords(place)).not.toHaveLength(0);
    expect(plugin.session.startNotice).toBe(GROK_PROFILE_NOTICE);
    expect(calls).toStrictEqual([]);
  });

  it('[GKH-02] a plugin outside a profile keeps its bare variables and names no home (valid)', () => {
    const { outside } = rig();
    expect(outside.session.startEnv('m')).toStrictEqual({ ...GROK_BARE_ENV });
    expect(outside.auth.loginFix).toBe('grok login');
  });

  it('[GKH-03] the listing gives the skill folders and the user plugins only (valid, invalid)', async () => {
    expect(grokExtrasOf(REPORT, HOME)).toStrictEqual(EXTRAS);
    for (const text of ['', 'no json', '[]', '{}', '{"skills":[]}']) {
      expect(grokExtrasOf(text, HOME)).toBeUndefined();
    }
    const { plugin, calls } = rig({ stdout: REPORT });
    const { problem, text } = await prepared(plugin, { [CONFIG]: '[marketplace]\na = true\n' });
    expect(problem).toContain('the isolation is not complete: 1 listed items');
    const clean = await prepared(rig({ stdout: '{"skills":[],"plugins":[]}' }).plugin, {});
    expect(clean.problem).toBeUndefined();
    expect(text).toBe(grokConfigText('[marketplace]\na = true', EXTRAS));
    expect(text).toContain(
      `ignore = ["${ROOT}", "${ROOT}/a\\"b", "${ROOT}/pack/one", "${ROOT}/tdd"]`,
    );
    expect(text).toContain(String.raw`disabled = ["a\"b", "mine"]`);
    expect(calls.map((call) => call.args)).toStrictEqual([['inspect', '--json']]);
    expect(calls[0]?.env?.['GROK_HOME']).toBe(FOLDER);
  });

  it('[GKH-04] a second prepare gives the same text (exceptional)', async () => {
    const first = grokConfigText('', EXTRAS);
    const again = await prepared(rig({ stdout: REPORT }).plugin, { [CONFIG]: first });
    expect(again.text).toBe(first);
  });

  it('[GKH-05] a failed listing or an own table keeps the earlier config and names the reason (invalid)', async () => {
    const first = grokConfigText('', EXTRAS);
    const failed = await prepared(rig({ code: 1, stdout: REPORT }).plugin, { [CONFIG]: first });
    expect(failed).toStrictEqual({
      problem: 'grok inspect gave no list of skills and plugins',
      text: first,
    });
    const own = '[skills]\npaths = []\n';
    const { plugin, calls } = rig({ stdout: REPORT });
    const refused = await prepared(plugin, { [CONFIG]: own });
    expect(refused.text).toBe(own);
    expect(refused.problem).toContain('its own skills or plugins settings');
    expect(calls).toStrictEqual([]);
  });

  it('[GKH-06] the telemetry writer goes to the named home, and to ~/.grok without a name (valid)', async () => {
    const profile = memorySetup({ [`${FOLDER}/agent_id`]: 'x' }, { env: { GROK_HOME: FOLDER } });
    await run(rig().outside.telemetry.enable(profile.setup));
    expect(profile.files.get(CONFIG)).toContain('telemetry.otel_enabled = true');
    const own = memorySetup({});
    const { home } = own.setup.paths;
    own.files.set(`${home}/.grok/agent_id`, 'x');
    await run(rig().outside.telemetry.enable(own.setup));
    expect(own.files.get(`${home}/.grok/config.toml`)).toContain('telemetry.otel_enabled = true');
  });

  it('[GKH-07] sessions are found in the profile and in the home of the person (valid, exceptional)', async () => {
    const { files } = memorySessions({
      [`${FOLDER}/sessions/%2Fin-profile/ses/updates.jsonl`]: '',
      [`${HOME}/.grok/sessions/%2Fin-home/ses/updates.jsonl`]: '',
    });
    expect(grokSessionDirectory(files, HOME, 'ses', 0, `${FOLDER}/sessions`)).toBe('/in-profile');
    expect(grokSessionDirectory(files, HOME, 'ses', 0)).toBe('/in-home');
    const roots: string[] = [];
    const usage = {
      queryRows: () => ok(undefined),
      nestedFiles: (root: string) => {
        roots.push(root);
        return ok([]);
      },
      readLines: () => ok(undefined),
      realPath: (target: string) => ok(target),
    };
    const env = { HOME, AGENT_DIRECTOR_HOME: '/director' };
    for (const source of grokSources(env, usage)) await run(source(0));
    for (const source of grokSources({ GROK_SESSIONS: '/only' }, usage)) await run(source(0));
    expect(grokSources({}, usage)).toHaveLength(0);
    expect(roots).toStrictEqual([`${HOME}/.grok/sessions`, `${FOLDER}/sessions`, '/only']);
    roots.length = 0;
    for (const source of grokSources({ ...env, GROK_HOME: '/own' }, usage)) await run(source(0));
    expect(roots).toStrictEqual(['/own/sessions', `${HOME}/.grok/sessions`, `${FOLDER}/sessions`]);
  });

  it('[GKH-08] the kept test reads the telemetry keys, also in an own table (valid, invalid)', () => {
    const kept = (text: string) => rig().plugin.session.profile?.telemetryKept(text);
    expect(kept(`${GROK_BLOCK}\n\n[ui]\na = 1\n`)).toBe(true);
    const own = GROK_BLOCK.split('\n').filter((line) => !line.startsWith('#'));
    expect(kept(['[telemetry]', ...own.map((line) => line.slice(10))].join('\n'))).toBe(true);
    expect(kept(GROK_BLOCK.replace('4318', '9999'))).toBe(false);
    expect(kept(`[ui]\n${GROK_BLOCK}`)).toBe(false);
    expect(kept(`${GROK_BLOCK}\n\n[telemetry]\ntrace_upload = false`)).toBe(false);
    expect(kept(`${GROK_BLOCK}\na = "x`)).toBe(false);
    expect(kept('')).toBe(false);
  });

  it('[GKH-09] a block with no closing marker is a failure, and the file stays (invalid)', async () => {
    const broken = `${grokConfigText('', EXTRAS).replace(EXTRAS_END, '')}\n[mine]\na = 1\n`;
    const { plugin, calls } = rig({ stdout: REPORT });
    expect(await prepared(plugin, { [CONFIG]: broken })).toStrictEqual({
      problem: 'failure',
      text: broken,
    });
    expect(calls).toStrictEqual([]);
  });

  it('[GKH-10] a failed listing keeps the earlier list and a table that Grok put into the block (exceptional)', async () => {
    const written = grokConfigText('', EXTRAS).replace(EXTRAS_END, `[mine]\na = 1\n${EXTRAS_END}`);
    const { problem, text } = await prepared(rig({ code: 1 }).plugin, { [CONFIG]: written });
    expect(problem).toBe('grok inspect gave no list of skills and plugins');
    expect(text).toBe(written);
  });

  it('[GKH-11] a root key that Grok put into the telemetry block stays (exceptional)', () => {
    const keys = 'paths = [\n  "a",\n]';
    const end = '# <<< better-effect otel grok';
    const written = `${GROK_BLOCK.replace(end, `${keys}\n${end}`)}\n\n[ui]\na = 1`;
    expect(withGrokBlock(written)).toBe(`${GROK_BLOCK}\n\n${keys}\n\n[ui]\na = 1`);
    expect(withoutGrokBlock(GROK_BLOCK)).toBe('');
  });

  it('[GKH-12] an own definition of skills or plugins leaves the file as it is (invalid)', async () => {
    const clashes = [
      'skills.ignore = ["/custom"]',
      'plugins = {}',
      '"plugins" . paths = []',
      '[skills] # mine\npaths = []',
      '[plugins.disabled]\na = 1',
    ];
    for (const own of clashes) {
      const { plugin, calls } = rig({ stdout: REPORT });
      const { problem, text } = await prepared(plugin, { [CONFIG]: own });
      expect(problem).toContain('its own skills or plugins settings');
      expect(text).toBe(own);
      expect(calls).toStrictEqual([]);
    }
  });

  it('[GKH-13] a subtable in the block stays, and a key that Grok added to a table of the block stops the rewrite (exceptional)', async () => {
    const mine = '[plugins.example]\na = 1';
    const first = grokConfigText('', EXTRAS);
    const written = first.replace(EXTRAS_END, `${mine}\n${EXTRAS_END}`);
    const kept = await prepared(rig({ stdout: REPORT }).plugin, { [CONFIG]: written });
    expect(kept.text).toBe(grokConfigText(mine, EXTRAS));
    const added = first.replace(EXTRAS_END, `paths = []\n${EXTRAS_END}`);
    const refused = await prepared(rig({ stdout: REPORT }).plugin, { [CONFIG]: added });
    expect(refused.problem).toContain('its own skills or plugins settings');
    expect(refused.text).toBe(added);
  });

  it('[GKH-14] a home path with a quote and a backslash is escaped (exceptional)', () => {
    const extras = grokExtrasOf('{"skills":[],"plugins":[]}', '/a"b\\c');
    if (extras === undefined) return unreachable('the listing is empty');
    expect(grokConfigText('', extras)).toContain(String.raw`ignore = ["/a\"b\\c/.agents/skills"]`);
  });

  it('[GKH-15] a config that cannot be rewritten without a loss stays, with a warning or a FAIL line (invalid, exceptional)', async () => {
    for (const text of [`${grokConfigText('', EXTRAS)}paths = []\n`, 'a = 1\na = 2\n']) {
      const { plugin, calls } = rig({ stdout: REPORT });
      const kept = await prepared(plugin, { [CONFIG]: text });
      expect(kept.problem).toContain('is left as it is');
      expect(kept.text).toBe(text);
      expect(calls).toStrictEqual([]);
    }
    const { telemetry } = rig().outside;
    const inString = `${GROK_BLOCK}\ntext = """\n${GROK_BLOCK}\n"""\n`;
    for (const text of [`${GROK_BLOCK}\na = "x\n`, inString]) {
      for (const change of [telemetry.enable, telemetry.disable]) {
        const { setup, files, lines } = memorySetup(
          { [CONFIG]: text },
          { env: { GROK_HOME: FOLDER } },
        );
        await run(change(setup));
        expect([...files]).toStrictEqual([[CONFIG, text]]);
        expect(lines.join('\n')).toContain(`FAIL Grok (${CONFIG} is left as it is`);
      }
    }
  });

  it('[GKH-16] an indented, dotted, inline or multi-line key in the telemetry block survives, also with CRLF (valid, exceptional)', async () => {
    const own =
      '  model = "grok"\n"a b".c = { d = 1 }\nlist = [\n  "x",\n]\ntext = """\none\ntwo"""';
    const end = '# <<< better-effect otel grok';
    const { telemetry } = rig().outside;
    for (const line of ['\n', '\r\n']) {
      const text = `${GROK_BLOCK.replace(end, `${own}\n${end}`)}\n`.replaceAll('\n', line);
      const { setup, files, lines } = memorySetup(
        { [CONFIG]: text },
        { env: { GROK_HOME: FOLDER } },
      );
      await run(telemetry.enable(setup));
      expect(parseToml(files.get(CONFIG) ?? '')).toStrictEqual(parseToml(text));
      await run(telemetry.disable(setup));
      expect(files.get(CONFIG)).toContain(own.replaceAll('\n', line));
      expect(files.get(CONFIG)).not.toContain('telemetry');
      expect(lines.join('\n')).not.toContain('FAIL');
    }
  });

  it('[GKH-17] the config is written once after a good listing, and an earlier item stays off while its folder is there (valid, invalid, exceptional)', async () => {
    const earlier = {
      skillFolders: [ROOT, `${ROOT}/gone`, `${ROOT}/old`],
      plugins: ['before'],
    };
    const first = grokConfigText('', earlier);
    const seed = { [CONFIG]: first, [`${ROOT}/old/SKILL.md`]: '' };
    const good = await prepared(rig({ stdout: REPORT }).plugin, seed);
    expect(good.text).toBe(
      grokConfigText('', {
        skillFolders: [ROOT, `${ROOT}/a"b`, `${ROOT}/old`, `${ROOT}/pack/one`, `${ROOT}/tdd`],
        plugins: ['a"b', 'before', 'mine'],
      }),
    );
    const { profile } = rig({ stdout: REPORT }).plugin.session;
    if (profile === undefined) return unreachable('grok has no profile');
    const { setup, files } = memorySetup(seed, { env: { GROK_HOME: FOLDER } });
    let reads = 0;
    const system = {
      ...setup.system,
      readText: (file: string) => {
        reads += 1;
        return reads === 1
          ? setup.system.readText(file)
          : err(new SetupError({ message: 'denied', code: 1 }));
      },
    };
    const lost = await run(profile.prepare({ setup: { ...setup, system }, cwd: '/main' }));
    expect(lost.kind).toBe('failure');
    expect(files.get(CONFIG)).toBe(first);
  });
});
