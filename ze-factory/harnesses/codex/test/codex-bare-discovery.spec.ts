import { describe, expect, it } from '@rstest/core';
import { err, ok, run, unreachable } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type {
  BareFound,
  HarnessPlace,
  HarnessStartInput,
} from '@better-effect/zf-harness-contract';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { CODEX_DISCOVERY_LIMIT_MS, codexMCPListWords } from '../src/bare-discovery.ts';
import { CODEX_NO_DEVELOPER_INSTRUCTIONS, CODEX_NO_NOTIFY, codexBareOf } from '../src/bare.ts';
import { codexHarness } from '../src/codex.ts';

const HOME = '/home/kit';
const PLACE: HarnessPlace = { root: '/work/tree', writable: ['/work/tree'], confine: false };
const INPUT: HarnessStartInput = { model: 'm', slot: 's', place: PLACE };
const HELP_FLAGS: readonly string[] = ['--json', '--disable', '-c'];
const FAKE_SECRET = 'fake-bearer-value-do-not-print';

interface Replies {
  readonly list?: ExecOutput | ExecError;
  readonly prompt?: ExecOutput | ExecError;
}

function skillsPrompt(lines: readonly string[]): string {
  const text = [
    '<skills_instructions>',
    '### Skill roots',
    `- \`r0\` = \`${HOME}/.codex/skills\``,
    '### Available skills',
    ...lines,
    '</skills_instructions>',
  ].join('\n');
  return JSON.stringify([{ type: 'message', content: [{ type: 'input_text', text }] }]);
}

function listOf(names: readonly string[]): ExecOutput {
  const entries = names.map((name) => ({ name, enabled: true }));
  return { code: 0, stdout: JSON.stringify(entries), stderr: '' };
}

function answer(stdout: string): ExecOutput {
  return { code: 0, stdout, stderr: '' };
}

function rig(replies: Replies, env: Readonly<Record<string, string>> = {}) {
  const calls: ExecInput[] = [];
  const host = {
    exec: (input: ExecInput) => {
      calls.push(input);
      const reply = input.args[0] === 'mcp' ? replies.list : replies.prompt;
      const none = new ExecError({ message: 'no reply', command: [], reason: 'failed' });
      const result =
        reply === undefined || reply instanceof ExecError ? err(reply ?? none) : ok(reply);
      return async () => Promise.resolve(result);
    },
    userHome: HOME,
    env,
  };
  return { calls, bare: codexBareOf(host) };
}

async function found(bare: ReturnType<typeof codexBareOf>): Promise<BareFound> {
  const discover = bare.discover;
  if (discover === undefined) return unreachable('the codex bare part has no discovery');
  const result = await run(discover(INPUT));
  return result.kind === 'ok' ? result.value : unreachable('the discovery failed with an error');
}

const GOOD: Replies = {
  list: listOf(['node_repl', 'tuicommander']),
  prompt: answer(
    skillsPrompt(['- tdd: (file: r0/tdd/SKILL.md)', '- qa: x (file: r0/qa/SKILL.md)']),
  ),
};

describe('codex bare discovery: unit tests generated from this BDD description: Given a fake exec that answers the server list and the prompt list of Codex, When the director discovers what a Codex start would load, Then it adds one -c word for each enabled server and one -c word for all user skills, counts them and reports no failure (CBD-01), it runs only the commands and flags that the help of Codex lists, in the home folder for the list and in the root of the place for the prompt, each bound by the limit (CBD-02), a failed command, a lost command and a text that is no list give no words and one failure line with no output of the command in it (CBD-03, CBD-04, CBD-05), hostile ids and paths are dropped and counted and no word holds them (CBD-06), more than 200 items are cut and counted (CBD-07), an empty home gives no words and no failure (CBD-08), and the plugin carries the discovery while its static start words stay as before (CBD-09)', () => {
  it('[CBD-01] one -c word for each enabled server and one for all user skills are found and counted (valid)', async () => {
    const { bare } = rig(GOOD);
    const result = await found(bare);
    expect(result.failed).toBeUndefined();
    expect(result.words).toStrictEqual([
      '-c',
      'mcp_servers.node_repl.enabled=false',
      '-c',
      'mcp_servers.tuicommander.enabled=false',
      '-c',
      `skills.config=[{path="${HOME}/.codex/skills/qa/SKILL.md",enabled=false},{path="${HOME}/.codex/skills/tdd/SKILL.md",enabled=false}]`,
    ]);
    expect(result.counts).toStrictEqual({ mcpOff: 2, skillsOff: 2, dropped: 0, capped: 0 });
  });

  it('[CBD-02] only listed commands and flags run, in the right folders, each with the limit (valid)', async () => {
    const { bare, calls } = rig(GOOD);
    await found(bare);
    expect(calls.map((call) => call.command)).toStrictEqual(['codex', 'codex']);
    expect(calls.map((call) => call.cwd)).toStrictEqual([HOME, PLACE.root]);
    expect(calls.map((call) => call.timeout)).toStrictEqual([
      CODEX_DISCOVERY_LIMIT_MS,
      CODEX_DISCOVERY_LIMIT_MS,
    ]);
    expect(CODEX_DISCOVERY_LIMIT_MS).toBeLessThanOrEqual(10_000);
    expect(calls[0]?.args).toStrictEqual(codexMCPListWords());
    const prompt = calls[1]?.args ?? [];
    expect(prompt.slice(0, 2)).toStrictEqual(['debug', 'prompt-input']);
    expect(prompt).toEqual(expect.arrayContaining(['mcp_servers.node_repl.enabled=false']));
    expect(prompt).toEqual(
      expect.arrayContaining([
        CODEX_NO_DEVELOPER_INSTRUCTIONS,
        CODEX_NO_NOTIFY,
        'plugins',
        'hooks',
      ]),
    );
    for (const call of calls) {
      const flags = call.args.filter((word) => word.startsWith('-'));
      expect(flags.every((flag) => HELP_FLAGS.includes(flag))).toBe(true);
      expect(call.env).toBeUndefined();
      expect(call.logFile).toBeUndefined();
    }
  });

  it('[CBD-03] a command that exits with a code gives no words and a failure line with no output in it (invalid)', async () => {
    const dirty = { code: 1, stdout: FAKE_SECRET, stderr: `bad config near ${FAKE_SECRET}` };
    const listFails = await found(rig({ ...GOOD, list: dirty }).bare);
    expect(listFails).toStrictEqual({
      words: [],
      counts: {},
      failed: 'codex mcp list exited with code 1',
    });
    const promptFails = await found(rig({ ...GOOD, prompt: dirty }).bare);
    expect(promptFails.failed).toBe('codex debug prompt-input exited with code 1');
    expect(promptFails.words).toStrictEqual([]);
    expect(JSON.stringify([listFails, promptFails])).not.toContain(FAKE_SECRET);
  });

  it('[CBD-04] a lost or timed out command gives the first line of its error, cut to 200 characters (exceptional)', async () => {
    const timeout = new ExecError({
      message: 'codex: no end after 5000 ms',
      command: [],
      reason: 'timeout',
    });
    expect((await found(rig({ ...GOOD, list: timeout }).bare)).failed).toBe(
      'codex: no end after 5000 ms',
    );
    const long = new ExecError({
      message: `\n  ${'x'.repeat(300)}\nsecond line`,
      command: [],
      reason: 'failed',
    });
    const lost = await found(rig({ ...GOOD, prompt: long }).bare);
    expect(lost.failed).toBe('x'.repeat(200));
    expect(lost.words).toStrictEqual([]);
    expect((await found(rig({}).bare)).failed).toBe('no reply');
  });

  it('[CBD-05] a text that is no list gives no words and a fixed failure line (invalid)', async () => {
    const noList = await found(rig({ ...GOOD, list: answer(`oops ${FAKE_SECRET}`) }).bare);
    expect(noList.failed).toBe('codex mcp list printed no list of servers');
    const noPrompt = await found(rig({ ...GOOD, prompt: answer(`oops ${FAKE_SECRET}`) }).bare);
    expect(noPrompt.failed).toBe('codex debug prompt-input printed no prompt list');
    expect(JSON.stringify([noList, noPrompt])).not.toContain(FAKE_SECRET);
  });

  it('[CBD-06] hostile ids and paths are dropped and counted, and no word holds them (invalid)', async () => {
    const { bare } = rig({
      list: listOf(['ok-id', 'a.b', "x'y", '$(id)', 'a b']),
      prompt: answer(
        skillsPrompt([
          '- a: (file: r0/ok/SKILL.md)',
          '- b: (file: r0/a"b/SKILL.md)',
          '- c: (file: r0/a$b/SKILL.md)',
          '- d: (file: r0/a`b/SKILL.md)',
          '- e: (file: r0/../x/SKILL.md)',
          "- f: (file: r0/a'b/SKILL.md)",
        ]),
      ),
    });
    const result = await found(bare);
    expect(result.counts).toStrictEqual({ mcpOff: 1, skillsOff: 1, dropped: 4 + 5, capped: 0 });
    const text = result.words.join('\n');
    expect(text).toContain('mcp_servers.ok-id.enabled=false');
    expect(text).toContain(`${HOME}/.codex/skills/ok/SKILL.md`);
    for (const bad of ['a.b', "x'y", '$(id)', 'a b', 'a"b', 'a$b', 'a`b', '..', "a'b"]) {
      expect(text).not.toContain(bad);
    }
  });

  it('[CBD-07] more than 200 servers are cut to the first 200 in sorted order and counted (exceptional)', async () => {
    const names = Array.from({ length: 230 }, (_, at) => `m${String(at).padStart(3, '0')}`);
    const { bare } = rig({ list: listOf(names), prompt: answer(skillsPrompt([])) });
    const result = await found(bare);
    expect(result.words.filter((word) => word === '-c')).toHaveLength(200);
    expect(result.words).toContain('mcp_servers.m199.enabled=false');
    expect(result.words).not.toContain('mcp_servers.m200.enabled=false');
    expect(result.counts).toStrictEqual({ mcpOff: 200, skillsOff: 0, dropped: 0, capped: 30 });
  });

  it('[CBD-08] a home with no server and no skill gives no word and no failure (exceptional)', async () => {
    const { bare } = rig({ list: answer('[]'), prompt: answer('[]') });
    expect(await found(bare)).toStrictEqual({
      words: [],
      counts: { mcpOff: 0, skillsOff: 0, dropped: 0, capped: 0 },
      failed: undefined,
    });
  });

  it('[CBD-09] a CODEX_HOME root is read, and the plugin carries the discovery with its static words unchanged (valid)', async () => {
    const text = [
      '<skills_instructions>',
      '### Skill roots',
      '- `r0` = `/data/codex/skills`',
      '### Available skills',
      '- z: (file: r0/z/SKILL.md)',
      '</skills_instructions>',
    ].join('\n');
    const prompt = answer(JSON.stringify([{ content: [{ text }] }]));
    const moved = await found(
      rig({ list: answer('[]'), prompt }, { CODEX_HOME: '/data/codex' }).bare,
    );
    expect(moved.counts['skillsOff']).toBe(1);
    const plain = await found(rig({ list: answer('[]'), prompt }).bare);
    expect(plain.counts['skillsOff']).toBe(0);
    const codex = codexHarness({
      exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
      env: {},
      userHome: HOME,
      readText: () => async () => Promise.resolve(ok(undefined)),
      listedModels: () => [],
    });
    expect(codex.session.bare.discover).toBeDefined();
    expect(codex.session.startCommand(INPUT).join(' ')).not.toContain('mcp_servers');
    expect(codex.session.startCommand(INPUT).join(' ')).not.toContain('skills.config');
    expect(codex.session.bare.args(INPUT).slice(-4)).toStrictEqual([
      '-c',
      CODEX_NO_DEVELOPER_INSTRUCTIONS,
      '-c',
      CODEX_NO_NOTIFY,
    ]);
  });
});
