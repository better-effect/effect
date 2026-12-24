import { describe, expect, it } from '@rstest/core';
import { err, ok, run, unreachable } from '@better-effect/kernel';
import { inProfile } from '@better-effect/zf-harness-contract';
import type { HarnessHost, HarnessPlugin } from '@better-effect/zf-harness-contract';
import {
  EXTRAS_END,
  EXTRAS_START,
  parseToml,
  SetupError,
} from '@better-effect/zf-harness-contract/otel';
import { memorySetup } from '@better-effect/zf-harness-contract/testkit';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { codexHarness } from '../src/codex.ts';
import { CODEX_BLOCK } from '../src/otel/setup-codex.ts';
import { CODEX_PROFILE_NOTICE, profileConfigText } from '../src/profile.ts';

const HOME = '/home/kit';
const FOLDER = '/director/profiles/codex';
const CONFIG = `${FOLDER}/config.toml`;
const PLACE = { root: '/work/tree', writable: ['/work/tree'], confine: false };
const INPUT = { model: 'm', slot: 's', place: PLACE };
const SKILL = `${HOME}/.agents/skills/tdd/SKILL.md`;

function promptOf(files: readonly string[]): string {
  const text = [
    '<skills_instructions>',
    `- \`r0\` = \`${HOME}/.agents/skills\``,
    ...files.map((file) => `- one: text (file: r0/${file})`),
    '</skills_instructions>',
  ].join('\n');
  return JSON.stringify([{ type: 'message', content: [{ type: 'input_text', text }] }]);
}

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
  return { calls, plugin: inProfile(codexHarness, FOLDER)(host), outside: codexHarness(host) };
}

async function prepared(plugin: HarnessPlugin, seed: Readonly<Record<string, string>>) {
  const { profile } = plugin.session;
  if (profile === undefined) return unreachable('codex has no profile');
  const { setup, files } = memorySetup(seed, { env: { CODEX_HOME: FOLDER } });
  const result = await run(profile.prepare({ setup, cwd: '/main' }));
  return { problem: result.kind === 'ok' ? result.value : result.kind, text: files.get(CONFIG) };
}

describe('codex profile: unit tests generated from this BDD description: Given a Codex plugin inside and outside a profile home of the director, When it starts and when the director prepares the profile, Then a start in the profile names the profile home and has no listing step (CDP-01), a plugin outside a profile starts as before (CDP-02), the login pointer is a link to the auth file of the person and never to the profile itself (CDP-03), the login test runs with the profile home (CDP-04), the prepare step runs one listing, turns the skills off in config.toml and keeps what Codex wrote there (CDP-05), a second prepare gives the same text (CDP-06), a failed listing keeps the earlier config and names the reason (CDP-07), more than 200 skills are all turned off (CDP-08), a refused path is named as an isolation that is not complete (CDP-09), and the kept test sees a removed or changed telemetry line but not a table that Codex added (CDP-10), and a block with no closing marker leaves the file as it is (CDP-11), and a table that Codex wrote before the last marker or during a failed listing stays (CDP-12), only the entries of the director leave the block (CDP-13), and an own skills or otel definition that would clash leaves the file as it is (CDP-14), and a config that the director cannot rewrite without a loss stays as it is at the start, at the telemetry install and at its removal (CDP-15), while each valid TOML shape survives a rewrite (CDP-16), an entry that a person turned on in the block stays (CDP-17), and the live config changes only in the one write after a good listing, which keeps the earlier list as far as its files are there (CDP-18)', () => {
  it('[CDP-01] a start in the profile has the home variable, the static words and no listing step (valid)', () => {
    const { plugin, calls } = rig();
    expect(plugin.session.startEnv('m')).toStrictEqual({ CODEX_HOME: FOLDER });
    expect(plugin.session.bare.discover).toBeUndefined();
    const words = plugin.session.startCommand(INPUT);
    expect(words.join(' ')).not.toMatch(/mcp_servers|skills\.config/u);
    expect(words).toContain('memories');
    expect(plugin.session.startNotice).toBe(CODEX_PROFILE_NOTICE);
    expect(calls).toStrictEqual([]);
  });

  it('[CDP-02] a plugin outside a profile keeps the words, the listing and an empty environment (valid)', () => {
    const { plugin, outside } = rig();
    expect(outside.session.profileHome).toBeUndefined();
    expect(outside.session.startEnv('m')).toStrictEqual({});
    expect(outside.session.bare.discover).toBeTypeOf('function');
    expect(outside.auth.loginFix).toBe('codex login');
    expect(outside.session.startCommand(INPUT)).toStrictEqual(plugin.session.startCommand(INPUT));
  });

  it('[CDP-03] the pointer is a link to the auth file of the person, also with an own CODEX_HOME (valid, exceptional)', () => {
    const link = (file: string) => ({ kind: 'link', name: 'auth.json', file });
    expect(rig().plugin.session.profile?.pointer).toStrictEqual(link(`${HOME}/.codex/auth.json`));
    const named = rig({}, { CODEX_HOME: '/own/codex' }).plugin;
    expect(named.session.profile?.pointer).toStrictEqual(link('/own/codex/auth.json'));
    expect(named.session.startEnv('m')).toStrictEqual({ CODEX_HOME: FOLDER });
  });

  it('[CDP-04] the login test runs with the profile home, and its fix names the login entry (valid, invalid)', async () => {
    const { plugin, calls } = rig({ code: 1, stderr: 'Not logged in' });
    const kind = await run(plugin.auth.loginKind());
    expect(kind).toStrictEqual(ok('none'));
    expect(calls.map((call) => [call.args.join(' '), call.env])).toStrictEqual([
      ['login status', { CODEX_HOME: FOLDER }],
    ]);
    expect(plugin.auth.loginFix).toBe('pnpm contribute --login codex');
  });

  it('[CDP-05] one listing turns the skills off and the text of Codex stays (valid)', async () => {
    const { plugin, calls } = rig({ stdout: promptOf(['tdd/SKILL.md']) });
    const trust = '[projects."/main"]\ntrust_level = "trusted"';
    const { problem, text } = await prepared(plugin, { [CONFIG]: `${trust}\n` });
    expect(problem).toBeUndefined();
    expect(text).toBe(profileConfigText(trust, [SKILL]));
    expect(text).toContain(trust);
    expect(text).toContain(`[[skills.config]]\npath = "${SKILL}"\nenabled = false`);
    expect(text).toContain(CODEX_BLOCK);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args.slice(0, 2)).toStrictEqual(['debug', 'prompt-input']);
    expect(calls[0]?.env).toStrictEqual({ CODEX_HOME: FOLDER });
  });

  it('[CDP-06] a second prepare gives the same text, and an empty listing leaves no block (valid, exceptional)', async () => {
    const first = profileConfigText('', [SKILL]);
    const again = await prepared(rig({ stdout: promptOf(['tdd/SKILL.md']) }).plugin, {
      [CONFIG]: first,
    });
    expect(again.text).toBe(first);
    const none = await prepared(rig({ stdout: '[]' }).plugin, { [CONFIG]: first });
    expect(none.text).not.toContain(EXTRAS_START);
    expect(none.text).toBe(`${CODEX_BLOCK}\n`);
  });

  it('[CDP-07] a failed listing keeps the earlier config and names the reason (invalid)', async () => {
    const first = profileConfigText('', [SKILL]);
    const failed = await prepared(rig({ code: 2, stderr: 'no' }).plugin, { [CONFIG]: first });
    expect(failed.text).toBe(first);
    expect(failed.problem).toContain('codex debug prompt-input exited with code 2');
  });

  it('[CDP-08] more than 200 skills are all turned off (exceptional)', async () => {
    const names = Array.from({ length: 250 }, (_, at) => `s${String(at)}/SKILL.md`);
    const { problem, text } = await prepared(rig({ stdout: promptOf(names) }).plugin, {});
    expect(problem).toBeUndefined();
    expect(text?.split('[[skills.config]]')).toHaveLength(names.length + 1);
  });

  it('[CDP-09] a refused path is named, and the other skills are off (invalid)', async () => {
    const stdout = promptOf(['tdd/SKILL.md', 'a"b/SKILL.md']);
    const { problem, text } = await prepared(rig({ stdout }).plugin, {});
    expect(problem).toContain('the isolation is not complete: 1 listed items');
    expect(text).toBe(profileConfigText('', [SKILL]));
  });

  it('[CDP-10] the kept test reads the lines of the telemetry block (valid, invalid)', () => {
    const kept = (text: string) => rig().plugin.session.profile?.telemetryKept(text);
    expect(kept(profileConfigText('', [SKILL]))).toBe(true);
    const inside = CODEX_BLOCK.replace('\n# <<<', '\n\n[projects."/x"]\n# <<<');
    expect(kept(inside)).toBe(true);
    expect(kept(CODEX_BLOCK.replace('4318', '9999'))).toBe(false);
    expect(kept(CODEX_BLOCK.replace('[otel]', '[otel]\n[other]'))).toBe(false);
    expect(kept(`${CODEX_BLOCK}\na = "x`)).toBe(false);
    expect(kept('')).toBe(false);
  });

  it('[CDP-11] a block with no closing marker is a failure, and the file stays (invalid, exceptional)', async () => {
    const whole = profileConfigText('', [SKILL]);
    for (const end of [EXTRAS_END, '# <<< better-effect otel']) {
      const broken = `${whole.replace(end, '# lost')}\n[mine]\na = 1\n`;
      const { plugin, calls } = rig({ stdout: promptOf([]) });
      expect(await prepared(plugin, { [CONFIG]: broken })).toStrictEqual({
        problem: 'failure',
        text: broken,
      });
      expect(calls).toStrictEqual([]);
    }
  });

  it('[CDP-12] a table that Codex wrote before the last marker stays, also when the listing fails (exceptional)', async () => {
    const trust = '[projects."/main"]\ntrust_level = "trusted"';
    const end = '# <<< better-effect otel';
    const written = profileConfigText('', [SKILL]).replace(end, `\n${trust}\n${end}`);
    const listed = await prepared(rig({ stdout: promptOf(['tdd/SKILL.md']) }).plugin, {
      [CONFIG]: written,
    });
    const failed = await prepared(rig({ code: 2 }).plugin, { [CONFIG]: written });
    expect(failed.problem).toContain('exited with code 2');
    for (const { text } of [listed, failed]) {
      expect(text).toContain(trust);
      expect(text).toContain(`path = "${SKILL}"`);
      expect(text?.split('[otel]')).toHaveLength(2);
    }
  });

  it('[CDP-13] a plugin table and an other skills entry in the block stay (valid, exceptional)', async () => {
    const mine = '[plugins.example]\nenabled = true\n\n[[skills.config]]\nname = "own"';
    const written = profileConfigText('', [SKILL]).replace(EXTRAS_END, `${mine}\n${EXTRAS_END}`);
    const stdout = promptOf(['tdd/SKILL.md']);
    const { problem, text } = await prepared(rig({ stdout }).plugin, { [CONFIG]: written });
    expect(problem).toBeUndefined();
    expect(text).toBe(profileConfigText(mine, [SKILL]));
  });

  it('[CDP-14] an own definition that clashes leaves the file as it is (invalid)', async () => {
    const clashes = [
      'skills.config = []',
      'skills = {}',
      '[skills]\nconfig = []',
      '[skills.config]\na = 1',
    ];
    for (const own of clashes) {
      const { plugin, calls } = rig({ stdout: promptOf([]) });
      const { problem, text } = await prepared(plugin, { [CONFIG]: own });
      expect(problem).toContain('its own skills.config');
      expect(text).toBe(own);
      expect(calls).toStrictEqual([]);
    }
    const fine = '[skills]\nbundled = true\n\n[[skills.config]]\nname = "x"';
    const kept = await prepared(rig({ stdout: '[]' }).plugin, { [CONFIG]: fine });
    expect(kept.problem).toBeUndefined();
    expect(kept.text).toContain(fine);
    for (const otel of ['otel.environment = "x"', 'otel = {}']) {
      const { setup, files, lines } = memorySetup(
        { [CONFIG]: otel },
        { env: { CODEX_HOME: FOLDER } },
      );
      await run(rig().outside.telemetry.enable(setup));
      expect(files.get(CONFIG)).toBe(otel);
      expect(lines.join('\n')).toContain('FAIL Codex');
    }
  });

  it('[CDP-15] a config that cannot be rewritten without a loss stays, with a warning or a FAIL line (invalid, exceptional)', async () => {
    const whole = profileConfigText('', [SKILL]);
    const extrasLast = `${CODEX_BLOCK}\n\n${whole.slice(0, whole.indexOf(CODEX_BLOCK))}`;
    for (const text of [`${extrasLast.trimEnd()}\nnote = "x"\n`, 'a = 1\na = 2\n', 'a = "x\n']) {
      const { plugin, calls } = rig({ stdout: promptOf([]) });
      const kept = await prepared(plugin, { [CONFIG]: text });
      expect(kept.problem).toContain('is left as it is');
      expect(kept.text).toBe(text);
      expect(calls).toStrictEqual([]);
    }
    const after = `[mine]\na = 1\n\n${CODEX_BLOCK}\nnote = "x"\n`;
    const { telemetry } = rig().outside;
    for (const text of [after, `${CODEX_BLOCK}\na = "x\n`]) {
      for (const change of [telemetry.enable, telemetry.disable]) {
        const { setup, files, lines } = memorySetup(
          { [CONFIG]: text },
          { env: { CODEX_HOME: FOLDER } },
        );
        const { size } = files;
        await run(change(setup));
        expect(files.get(CONFIG)).toBe(text);
        expect(files.size).toBe(size);
        expect(lines.join('\n')).toContain(`FAIL Codex (${CONFIG} is left as it is`);
      }
    }
  });

  it('[CDP-16] a quoted header, CRLF, multi-line values, inline tables and dotted keys survive (valid, exceptional)', async () => {
    const own = [
      'a.b = { c = [1, 2] }',
      'text = """',
      '[otel]',
      '"""',
      '["x y"]',
      'list = [',
      '  "one",',
      ']',
      '',
    ];
    const { telemetry } = rig().outside;
    for (const end of ['\n', '\r\n']) {
      const plain = own.filter((line) => line !== '[otel]').join(end);
      const text = `${plain}["otel"]${end}environment = "mine"${end}`;
      const { setup, files, lines } = memorySetup(
        { [CONFIG]: text },
        { env: { CODEX_HOME: FOLDER } },
      );
      await run(telemetry.enable(setup));
      const enabled = files.get(CONFIG) ?? '';
      expect(lines.join('\n')).not.toContain('FAIL');
      expect(enabled).toContain(plain.trimEnd());
      expect(enabled).not.toContain('["otel"]');
      const again = await prepared(rig({ stdout: '[]' }).plugin, { [CONFIG]: enabled });
      expect(again.problem).toBeUndefined();
      await run(telemetry.disable(setup));
      expect(parseToml(files.get(CONFIG) ?? '')).toStrictEqual(parseToml(text));
      const marked = memorySetup({ [CONFIG]: own.join(end) }, { env: { CODEX_HOME: FOLDER } });
      await run(telemetry.enable(marked.setup));
      expect(marked.files.get(CONFIG)).toBe(own.join(end));
      expect(marked.setup.report.failed).toBe(true);
    }
  });

  it('[CDP-17] an entry that a person turned on in the block stays in the file (exceptional)', async () => {
    const mine = '[[skills.config]]\npath = "/repo/SKILL.md"\nenabled = true';
    const written = profileConfigText('', [SKILL]).replace(EXTRAS_END, `${mine}\n${EXTRAS_END}`);
    const stdout = promptOf(['tdd/SKILL.md']);
    const { problem, text } = await prepared(rig({ stdout }).plugin, { [CONFIG]: written });
    expect(problem).toBeUndefined();
    expect(text).toBe(profileConfigText(mine, [SKILL]));
  });

  it('[CDP-18] the config is written once after a good listing, and an earlier item stays off while its file is there (valid, invalid, exceptional)', async () => {
    const first = profileConfigText('', [`${HOME}/.agents/skills/gone/SKILL.md`, SKILL]);
    const added = `${HOME}/.agents/skills/two/SKILL.md`;
    const seed = { [CONFIG]: first, [SKILL]: '' };
    const good = await prepared(rig({ stdout: promptOf(['two/SKILL.md']) }).plugin, seed);
    expect(good.text).toBe(profileConfigText('', [SKILL, added]));
    const { profile } = rig({ stdout: promptOf(['two/SKILL.md']) }).plugin.session;
    if (profile === undefined) return unreachable('codex has no profile');
    const { setup, files } = memorySetup(seed, { env: { CODEX_HOME: FOLDER } });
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
