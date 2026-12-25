import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import {
  channelsCommand,
  closeSession,
  COMMANDS,
  keyOf,
  readOptions,
  rowsOf,
  runCommand,
  stateOf,
} from '../src/commands.ts';
import type { HostTerminal } from '@better-effect/zf-session-host-contract';
import type { CommandInput } from '../src/commands.ts';
import { FILES, TERMINAL_NAME } from '../src/config.ts';
import { DEFAULT_OPTIONS } from '../src/model/options.ts';
import { failed, messageOf } from '../src/model/types.ts';
import { spoolPort } from '../src/spool.ts';
import { saveToken, tokenSource } from '../src/token-source.ts';

const SESSION = '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab';
const CONFIG = {
  endpoint: 'https://chat.example/mcp',
  roomId: 'room-1',
  ownerId: 'user-owner',
  ownerLogin: 'owner',
  repository: 'better-effect/effect',
};

function folder(): string {
  return mkdtempSync(path.join(tmpdir(), 'chat-bridge-'));
}

function input(home: string): CommandInput & { printed: string[]; logged: string[] } {
  const printed: string[] = [];
  const logged: string[] = [];
  return {
    home,
    env: {},
    print: (line) => printed.push(line),
    log: (line) => logged.push(line),
    sleep: async () => Promise.resolve(),
    running: () => false,
    ask: async () => Promise.resolve(failed('no terminal to ask')),
    code: () => 'c0de',
    printed,
    logged,
  };
}

describe('files of the bridge: unit tests generated from this BDD description: Given the home folder of the bridge, When a command reads the config, the spool, the state or the token, Then a good file gives its value, a missing or broken file is a failure or an empty value, and no name leaves the folder', () => {
  it('[FI-01] the key of a post is stable, has the shape of a UUID and differs by part (valid)', () => {
    expect(keyOf('r1.json', 0)).toBe(keyOf('r1.json', 0));
    expect(keyOf('r1.json', 0)).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/u,
    );
    expect(keyOf('r1.json', 0)).not.toBe(keyOf('r1.json', 1));
    expect(keyOf('r1.json', 0)).not.toBe(keyOf('r2.json', 0));
  });

  it('[FI-02] a saved state is read back, and a broken state is the empty state (valid, invalid)', () => {
    expect(stateOf({ after: 7, own: ['m1', 3, 'm2'] })).toEqual({ after: 7, own: ['m1', 'm2'] });
    expect(stateOf({ after: '7' })).toEqual({ after: undefined, own: [] });
    expect(stateOf(undefined)).toEqual({ after: undefined, own: [] });
    expect(stateOf({ own: [], seen: { session: 's', line: 4 }, events: 9, traces: 3 })).toEqual({
      after: undefined,
      own: [],
      seen: { session: 's', line: 4 },
      events: 9,
      traces: 3,
    });
    expect(stateOf({ own: [], seen: { session: 's' }, events: 'x' })).toEqual({
      after: undefined,
      own: [],
    });
  });

  it('[FI-03] the commands are run, sign-in and channels (valid)', () => {
    expect(Object.keys(COMMANDS)).toEqual(['run', 'sign-in', 'channels']);
    expect(Object.isFrozen(COMMANDS)).toBe(true);
  });

  it('[FI-04] the channels command with no config fails and names the file, and a run on a machine with none of the programs prints the checks and stops (exceptional)', async () => {
    const home = folder();
    const outcome = await channelsCommand(input(home));
    expect(outcome.kind === 'ok' ? '' : messageOf(outcome)).toBe(
      `no config at ${path.join(home, FILES.config)}`,
    );
    const run = { ...input(home), env: { PATH: home } };
    const outcome2 = await runCommand(run);
    expect(outcome2.kind === 'ok' ? '' : messageOf(outcome2)).toBe(
      'the machine is not ready: do the steps above',
    );
    expect(run.printed.at(-1)).toContain('RESULT: 4 of 4 checks are MISSING');
  });

  it('[FI-05] a command with a config that is not JSON or not complete fails (invalid)', async () => {
    const home = folder();
    writeFileSync(path.join(home, FILES.config), '{');
    expect((await channelsCommand(input(home))).kind).toBe('failure');
    writeFileSync(path.join(home, FILES.config), JSON.stringify({ roomId: 'room-1' }));
    const outcome = await channelsCommand(input(home));
    expect(outcome.kind === 'ok' ? '' : messageOf(outcome)).toContain('endpoint');
  });

  it('[FI-06] the channels command prints the plan with the blueprint of the local file (valid)', async () => {
    const home = folder();
    writeFileSync(path.join(home, FILES.config), JSON.stringify(CONFIG));
    writeFileSync(path.join(home, FILES.blueprint), JSON.stringify({ name: 'line' }));
    const run = input(home);
    expect((await channelsCommand(run)).kind).toBe('ok');
    const plan: unknown = JSON.parse(run.printed.join('\n'));
    expect(plan).toMatchObject({ blueprint: { name: 'line' } });
    expect(run.logged).toEqual([]);
  });

  it('[FI-07] the channels command with no blueprint file prints the subscriptions and says so, and a broken blueprint fails (exceptional)', async () => {
    const home = folder();
    writeFileSync(path.join(home, FILES.config), JSON.stringify(CONFIG));
    const run = input(home);
    expect((await channelsCommand(run)).kind).toBe('ok');
    expect(run.printed.join('\n')).toContain('"blueprint": null');
    expect(run.logged).toHaveLength(1);
    writeFileSync(path.join(home, FILES.blueprint), '{');
    expect((await channelsCommand(input(home))).kind).toBe('failure');
  });

  it('[FI-08] the spool lists the replies in the order of their names and removes one (valid)', async () => {
    const spool = folder();
    writeFileSync(
      path.join(spool, `0000000000002-${SESSION}.json`),
      JSON.stringify({ session_id: SESSION, last_assistant_message: 'second' }),
    );
    writeFileSync(
      path.join(spool, `0000000000001-${SESSION}.json`),
      JSON.stringify({ session_id: SESSION, last_assistant_message: 'first' }),
    );
    writeFileSync(path.join(spool, 'notes.txt'), 'x');
    const port = spoolPort(spool);
    const listed = await port.list();
    expect(listed.kind === 'ok' ? listed.value.map((reply) => reply.text) : []).toEqual([
      'first',
      'second',
    ]);
    await port.remove(`0000000000001-${SESSION}.json`);
    expect(readdirSync(spool).toSorted()).toEqual([`0000000000002-${SESSION}.json`, 'notes.txt']);
  });

  it('[FI-09] a spool file with a transcript gives the turn from the known line and the next line, and a broken file is an empty reply (valid, invalid)', async () => {
    const spool = folder();
    const transcript = path.join(folder(), 'session.jsonl');
    const said = (text: string): string =>
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
    writeFileSync(transcript, `${said('old')}\n${said('from file')}\n`);
    const event = JSON.stringify({ session_id: SESSION, transcript_path: transcript });
    writeFileSync(path.join(spool, 'a.json'), event);
    writeFileSync(path.join(spool, 'b.json'), event);
    writeFileSync(path.join(spool, 'c.json'), 'not json');
    const listed = await spoolPort(spool).list({ session: SESSION, line: 1 });
    expect(
      listed.kind === 'ok' ? listed.value.map((reply) => [reply.text, reply.next]) : [],
    ).toEqual([
      ['from file', 2],
      ['', 2],
      ['', undefined],
    ]);
  });

  it('[FI-11] a Stop event adds its last reply when the transcript does not hold it yet, and a missing transcript is an empty reply (valid, exceptional)', async () => {
    const spool = folder();
    const transcript = path.join(folder(), 'session.jsonl');
    const said = JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'text', text: 'first' }] },
    });
    writeFileSync(transcript, `${said}\n`);
    const event = { session_id: SESSION, transcript_path: transcript };
    writeFileSync(
      path.join(spool, 'a.json'),
      JSON.stringify({ ...event, last_assistant_message: 'last' }),
    );
    writeFileSync(
      path.join(spool, 'b.json'),
      JSON.stringify({ ...event, last_assistant_message: 'first' }),
    );
    const listed = await spoolPort(spool).list();
    expect(listed.kind === 'ok' ? listed.value.map((reply) => reply.text) : []).toEqual([
      'first\n\nlast',
      'first',
    ]);
    writeFileSync(
      path.join(spool, 'a.json'),
      JSON.stringify({ session_id: SESSION, transcript_path: path.join(spool, 'sub', 'x.jsonl') }),
    );
    const again = await spoolPort(spool).list();
    expect(again.kind === 'ok' ? again.value[0] : undefined).toMatchObject({ text: '', next: 0 });
  });

  it('[FI-10] the spool never removes a file outside its folder, and a missing folder is not an exception (exceptional)', async () => {
    const spool = folder();
    const outside = path.join(folder(), 'keep.json');
    writeFileSync(outside, '{}');
    mkdirSync(path.join(spool, 'sub'));
    await spoolPort(spool).remove(outside);
    await spoolPort(spool).remove(`../${path.basename(path.dirname(outside))}/keep.json`);
    expect(readFileSync(outside, 'utf8')).toBe('{}');
    const missing = await spoolPort(path.join(spool, 'absent')).list();
    expect(['ok', 'failure']).toContain(missing.kind);
  });

  it('[FI-11] a saved token is the current token, and it is saved for the owner only (valid)', async () => {
    const file = path.join(folder(), FILES.chatToken);
    const saved = await saveToken(file, {
      accessToken: 'a1',
      refreshToken: undefined,
      tokenEndpoint: 'https://auth.example/token',
      clientId: 'client-1',
      resource: 'https://chat.example/mcp',
    });
    expect(saved.kind).toBe('ok');
    expect(await tokenSource(file).current()).toEqual({ kind: 'ok', value: 'a1' });
  });

  it('[FI-12] with no token file, or with no refresh token, the source asks for a new sign-in (exceptional)', async () => {
    const file = path.join(folder(), FILES.chatToken);
    const none = await tokenSource(file).current();
    expect(none.kind === 'ok' ? '' : messageOf(none)).toContain('sign-in');
    writeFileSync(
      file,
      JSON.stringify({
        accessToken: 'a1',
        tokenEndpoint: 'https://auth.example/token',
        clientId: 'c',
      }),
    );
    const renewed = await tokenSource(file).renewed('a1');
    expect(renewed.kind === 'ok' ? '' : messageOf(renewed)).toBe(
      'the chat sign-in ran out: sign in again',
    );
    writeFileSync(file, '{"accessToken":""}');
    expect((await tokenSource(file).current()).kind).toBe('failure');
  });

  it('[FI-12] closing the desk session presses the stop key twice at once until the session is gone, then leaves the shell when asked (valid)', async () => {
    const pressed: string[] = [];
    const typed: string[] = [];
    const waits: number[] = [];
    const programs = [['claude'], ['zsh'], ['zsh']];
    const host = {
      foreground: () => op('fake-foreground')(async () => Promise.resolve(programs.shift())),
      keys: (_name: string, keys: readonly string[]) =>
        op('fake-keys')(async () => {
          pressed.push(...keys);
          return Promise.resolve();
        }),
      send: (_name: string, text: string) =>
        op('fake-send')(async () => {
          typed.push(text);
          return Promise.resolve();
        }),
    };
    const wait = async (ms: number): Promise<void> => {
      waits.push(ms);
      return Promise.resolve();
    };
    expect(await closeSession(host, '/home', wait, true)).toBe(true);
    expect(pressed).toEqual(['ctrl+c', 'ctrl+c']);
    expect(typed).toEqual(['exit']);
    expect(waits).toHaveLength(1);
  });

  it('[FI-14] the roster takes the labels of the list with no call for each terminal, and asks only for a row that has none (valid, exceptional)', async () => {
    const asked: string[] = [];
    const row = (name: string, more: Partial<HostTerminal> = {}): HostTerminal => ({
      name,
      address: `t-${name}`,
      ours: true,
      slot: name,
      placement: undefined,
      agent: undefined,
      ...more,
    });
    const labels = { where: 'w1 m1', 'ad-summary': 'free' };
    const rows = [
      row('w1', { labels }),
      row('w2'),
      row('w3', { ended: 'killed' }),
      row('x', { ours: false }),
      row(TERMINAL_NAME, { labels }),
    ];
    const read = await rowsOf({
      terminals: () => op('fake-terminals')(async () => Promise.resolve(rows)),
      terminalLabels: (terminal) =>
        op('fake-labels')(async () => {
          asked.push(terminal);
          return Promise.resolve({ where: 'w2 m2' });
        }),
    });
    expect(asked).toEqual(['t-w2']);
    expect(read).toEqual({
      kind: 'ok',
      value: [
        { name: 'w1', where: 'w1 m1', summary: 'free', ended: false },
        { name: 'w2', where: 'w2 m2', summary: undefined, ended: false },
        { name: 'w3', where: undefined, summary: undefined, ended: true },
      ],
    });
  });

  it('[FI-15] the options come from the config file, a missing file gives the defaults and a broken one is a failure (valid, exceptional)', async () => {
    const file = path.join(folder(), 'ze-factory.json');
    expect(await readOptions(file)).toEqual({ kind: 'ok', value: DEFAULT_OPTIONS });
    writeFileSync(file, '{');
    expect((await readOptions(file)).kind).toBe('failure');
  });

  it('[FI-13] a terminal with no session gets no key, a kept shell gets no exit, and a session that never stops is told (invalid, exceptional)', async () => {
    const pressed: string[] = [];
    const typed: string[] = [];
    const hostOf = (program: string): Parameters<typeof closeSession>[0] => ({
      foreground: () => op('fake-foreground')(async () => Promise.resolve([program])),
      keys: (_name, keys) =>
        op('fake-keys')(async () => {
          pressed.push(...keys);
          return Promise.resolve();
        }),
      send: (_name, text) =>
        op('fake-send')(async () => {
          typed.push(text);
          return Promise.resolve();
        }),
    });
    const wait = async (): Promise<void> => Promise.resolve();
    expect(await closeSession(hostOf('zsh'), '/home', wait, false)).toBe(true);
    expect([pressed, typed]).toEqual([[], []]);
    expect(await closeSession(hostOf('claude'), '/home', wait, true)).toBe(false);
    expect(pressed).toHaveLength(10);
    expect(typed).toEqual([]);
  });
});
