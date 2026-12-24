import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isString, propertyOf } from '@better-effect/kernel/guards';
import { CHANNELS_TOOL, CREATE_TOOL, FILES, WORKSPACES_TOOL } from '../src/config.ts';
import type { ChatToken } from '../src/model/oauth.ts';
import {
  addressOf,
  answersOf,
  choiceOf,
  menuOf,
  namedOf,
  pairedAuthor,
  roleChannels,
  channelName,
  unanswered,
  withAnswer,
} from '../src/model/setup.ts';
import { done, failed, messageOf } from '../src/model/types.ts';
import type { ChatEntry, ChatPage, Outcome } from '../src/model/types.ts';
import { githubSecret } from '../src/commands.ts';
import { readyConfig } from '../src/setup.ts';
import type { SetupInput } from '../src/setup.ts';

const CODE = 'a1b2c3d4e5f6';
const GITHUB_TOKEN = 'github_pat_11ABCDEFG0123456789_abcdef';
const ADDRESS = 'https://chat.example/mcp';
const PASTE = 'Paste the address here: ';
const NUMBER = 'Type the number. Press Enter: ';
const TOKEN: ChatToken = {
  accessToken: 'a1',
  refreshToken: 'r1',
  tokenEndpoint: 'https://auth.example/token',
  clientId: 'client-1',
  resource: ADDRESS,
};
const WORKSPACES = [{ workspaceId: 'w-1', name: 'Team' }];
const CHANNELS = [
  { channelId: 'c-1', roomId: 'room-1', name: 'be-desk', joined: true },
  { channelId: 'c-2', roomId: 'room-2', name: 'be-status', joined: false },
];
const COMPLETE = {
  endpoint: ADDRESS,
  roomId: 'room-1',
  repository: 'better-effect/effect',
  ownerLogin: 'owner',
  ownerId: 'user-owner',
};

interface World {
  readonly input: SetupInput;
  readonly home: string;
  readonly questions: { question: string; secret: boolean }[];
  readonly printed: string[];
  readonly signIns: string[];
  readonly listCalls: { tool: string; args: unknown }[];
  readonly makeCalls: { tool: string; args: unknown }[];
}

interface Setup {
  readonly answers?: Readonly<Record<string, readonly string[]>>;
  readonly pages?: readonly Outcome<ChatPage>[];
  readonly login?: Outcome<string>;
  readonly repository?: Outcome<string>;
  readonly signIn?: Outcome<ChatToken>;
  readonly noTerminal?: boolean;
  readonly workspaces?: Outcome<readonly unknown[]>;
  readonly channels?: Outcome<readonly unknown[]>;
  readonly make?: (args: unknown) => Outcome<unknown>;
}

function message(seq: number, author: string | undefined, text: string): ChatEntry {
  return { seq, messageId: `m-${String(seq)}`, kind: 'message', authorId: author, text };
}

function page(entries: readonly ChatEntry[]): Outcome<ChatPage> {
  return done({ entries, more: false });
}

function world(setup: Setup): World {
  const home = mkdtempSync(path.join(tmpdir(), 'chat-bridge-setup-'));
  const questions: { question: string; secret: boolean }[] = [];
  const printed: string[] = [];
  const signIns: string[] = [];
  const listCalls: { tool: string; args: unknown }[] = [];
  const makeCalls: { tool: string; args: unknown }[] = [];
  const pages = [...(setup.pages ?? [page([]), page([message(4, 'user-owner', CODE)])])];
  const answers = new Map(
    Object.entries({
      [PASTE]: [ADDRESS],
      [NUMBER]: ['1'],
      ...setup.answers,
    }).map(([question, given]) => [question, [...given]]),
  );
  const input: SetupInput = {
    home,
    print: (line) => printed.push(line),
    ask: async (question, secret) => {
      questions.push({ question, secret });
      return Promise.resolve(
        setup.noTerminal === true
          ? failed('no terminal to ask')
          : done(answers.get(question)?.shift() ?? ''),
      );
    },
    code: () => CODE,
    sleep: async () => Promise.resolve(),
    running: () => true,
    login: async () => Promise.resolve(setup.login ?? done('owner')),
    repository: async () => Promise.resolve(setup.repository ?? done('better-effect/effect')),
    signIn: async (endpoint) => {
      signIns.push(endpoint);
      return Promise.resolve(setup.signIn ?? done(TOKEN));
    },
    saveToken: async (file, token) => {
      writeFileSync(file, JSON.stringify(token));
      return Promise.resolve(done(undefined));
    },
    chat: () => ({
      read: async () => Promise.resolve(pages.shift() ?? page([])),
      post: async () => Promise.resolve(failed('the setup posts nothing')),
      make: async (tool, args) => {
        makeCalls.push({ tool, args });
        const name = propertyOf(args, 'name', isString) ?? '';
        return Promise.resolve(
          setup.make === undefined ? done({ roomId: `room-${name}`, name }) : setup.make(args),
        );
      },
      list: async (tool, args) => {
        listCalls.push({ tool, args });
        return Promise.resolve(
          tool === WORKSPACES_TOOL
            ? (setup.workspaces ?? done(WORKSPACES))
            : (setup.channels ?? done(CHANNELS)),
        );
      },
    }),
  };
  return { input, home, questions, printed, signIns, listCalls, makeCalls };
}

function savedConfig(home: string): unknown {
  return JSON.parse(readFileSync(path.join(home, FILES.config), 'utf8'));
}

async function failureOf(setup: Setup): Promise<string> {
  const config = await readyConfig(world(setup).input);
  return config.kind === 'ok' ? '' : messageOf(config);
}

describe('one-command setup: unit tests generated from this BDD description: Given a home folder of the bridge that is empty, half filled or complete, When the owner runs the bridge, Then the bridge asks one time for the pasted address, asks for no GitHub token, reads the repository and the login itself, signs in to the chat, finds the three channels by their names and makes the missing ones, pins the member who posted the pairing code as the owner, and a wrong answer or a missing terminal is a failure that leaves no broken config', () => {
  it('[SU-01] an empty home asks only for the address, finds the desk channel by its name, makes the missing channel, and saves the config (valid)', async () => {
    const run = world({});
    const config = await readyConfig(run.input);
    expect(config.kind).toBe('ok');
    expect(run.questions).toEqual([{ question: PASTE, secret: false }]);
    expect(run.signIns).toEqual([ADDRESS]);
    expect(savedConfig(run.home)).toEqual(COMPLETE);
    expect(existsSync(path.join(run.home, FILES.githubToken))).toBe(false);
    expect(run.printed).toContain(`  THE CODE: ${CODE}`);
    expect(run.printed).toContain('  desk: FOUND be-desk');
    expect(run.printed).toContain('  status: FOUND be-status');
    expect(run.printed).toContain('  runners: MADE the channel better-effect-runners');
    expect(run.printed.some((line) => line.includes('drag each new channel'))).toBe(true);
    expect(run.makeCalls).toEqual([
      {
        tool: CREATE_TOOL,
        args: { workspaceId: 'w-1', name: 'better-effect-runners', visibility: 'public' },
      },
    ]);
    expect(run.listCalls).toEqual([
      { tool: WORKSPACES_TOOL, args: {} },
      { tool: CHANNELS_TOOL, args: { workspaceId: 'w-1' } },
    ]);
  });

  it('[SU-02] the pasted command of the chat app gives the address, and it is asked one time only (valid)', async () => {
    const run = world({
      answers: { [PASTE]: [`claude mcp add --transport http team ${ADDRESS}/`] },
    });
    await readyConfig(run.input);
    expect(savedConfig(run.home)).toMatchObject({ endpoint: ADDRESS });
    const again = world({});
    writeFileSync(path.join(again.home, FILES.config), JSON.stringify({ endpoint: ADDRESS }));
    await readyConfig(again.input);
    expect(again.questions.map((asked) => asked.question)).not.toContain(PASTE);
  });

  it('[SU-03] the config is a file for the owner only (valid)', async () => {
    const run = world({});
    await readyConfig(run.input);
    const PRIVATE = 0o600;
    const OTHERS = 0o077;
    for (const name of [FILES.config]) {
      expect(statSync(path.join(run.home, name)).mode & OTHERS).toBe(0);
      expect(statSync(path.join(run.home, name)).mode & PRIVATE).toBe(PRIVATE);
    }
  });

  it('[SU-04] a complete home asks nothing, signs in nowhere and reads no channel (valid)', async () => {
    const run = world({ pages: [failed('the channel is not read')] });
    writeFileSync(path.join(run.home, FILES.config), JSON.stringify(COMPLETE));
    writeFileSync(path.join(run.home, FILES.githubToken), `${GITHUB_TOKEN}\n`);
    writeFileSync(path.join(run.home, FILES.chatToken), JSON.stringify(TOKEN));
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.ownerId : '').toBe('user-owner');
    expect(run.questions).toEqual([]);
    expect(run.signIns).toEqual([]);
    expect(run.listCalls).toEqual([]);
  });

  it('[SU-05] with two workspaces the owner picks one, and a wrong number is asked again (valid, invalid)', async () => {
    const run = world({
      workspaces: done([...WORKSPACES, { workspaceId: 'w-2', name: 'Other' }]),
      answers: { [NUMBER]: ['9', 'two', '2'] },
    });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.roomId : '').toBe('room-1');
    expect(run.listCalls[1]).toEqual({ tool: CHANNELS_TOOL, args: { workspaceId: 'w-2' } });
    expect(run.printed).toContain('  That is not a number from 1 to 2. Try again.');
  });

  it('[SU-06] when the repository cannot be read from the folder, the bridge asks for it (exceptional)', async () => {
    const run = world({
      repository: done(''),
      answers: { 'Repository (owner/name): ': ['better-effect/effect'] },
    });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.repository : '').toBe('better-effect/effect');
    expect(run.questions[1]?.question).toBe('Repository (owner/name): ');
    expect(run.questions.every((asked) => !asked.secret)).toBe(true);
  });

  it('[SU-07] a message of another text, of an earlier time or with no author does not pair (invalid)', async () => {
    const run = world({
      pages: [
        page([message(3, 'user-early', CODE)]),
        page([message(4, 'user-other', `${CODE} please`), message(5, undefined, CODE)]),
        page([message(7, 'user-late', CODE), message(6, 'user-owner', ` ${CODE}\n`)]),
      ],
    });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.ownerId : '').toBe('user-owner');
  });

  it('[SU-08] a paste with no https address is refused and nothing is saved (invalid)', async () => {
    const run = world({ answers: { [PASTE]: ['http://x/mcp'] } });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? '' : messageOf(config)).toContain('holds no https address');
    expect(existsSync(path.join(run.home, FILES.config))).toBe(false);
    expect(run.signIns).toEqual([]);
  });

  it('[SU-09] the GitHub token is the file of the home when it holds one, else the token of the gh sign-in, and no token is a failure (valid, exceptional)', async () => {
    const home = mkdtempSync(path.join(tmpdir(), 'chat-bridge-secret-'));
    const signed = async (): Promise<Outcome<string>> => Promise.resolve(done(`${GITHUB_TOKEN}\n`));
    expect(await githubSecret(home, signed)).toEqual({ kind: 'ok', value: GITHUB_TOKEN });
    writeFileSync(path.join(home, FILES.githubToken), 'gho_0123456789abcdefghijABCDEFGHIJ\n');
    expect(await githubSecret(home, signed)).toEqual({
      kind: 'ok',
      value: 'gho_0123456789abcdefghijABCDEFGHIJ',
    });
    const none = await githubSecret(
      mkdtempSync(path.join(tmpdir(), 'chat-bridge-secret-')),
      async () => Promise.resolve(done('')),
    );
    expect(none.kind === 'ok' ? '' : messageOf(none)).toContain('gh gave no GitHub token');
    const broken = await githubSecret(home.replace('secret', 'absent'), async () =>
      Promise.resolve(failed('gh is gone')),
    );
    expect(broken.kind === 'ok' ? '' : messageOf(broken)).toBe('gh is gone');
  });

  it('[SU-10] a workspace with no channel gets all three, and the new desk is the channel of the bridge (valid)', async () => {
    const run = world({ channels: done([]) });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.roomId : '').toBe('room-better-effect-desk');
    expect(run.makeCalls.map((call) => propertyOf(call.args, 'name', isString))).toEqual([
      'better-effect-desk',
      'better-effect-status',
      'better-effect-runners',
    ]);
    expect(run.questions).toEqual([{ question: PASTE, secret: false }]);
  });

  it('[SU-16] when the chat refuses an open channel the bridge makes it with the default of the chat, and with two desks the owner picks one (exceptional, valid)', async () => {
    const closed = world({
      channels: done([]),
      make: (args) =>
        propertyOf(args, 'visibility', isString) === undefined
          ? done({ roomId: 'room-made', name: 'made' })
          : failed('no such visibility'),
    });
    const made = await readyConfig(closed.input);
    expect(made.kind === 'ok' ? made.value.roomId : '').toBe('room-made');
    expect(closed.makeCalls).toHaveLength(6);
    const two = world({
      channels: done([...CHANNELS, { roomId: 'room-9', name: 'old-desk', joined: true }]),
      answers: { [NUMBER]: ['2'] },
    });
    const picked = await readyConfig(two.input);
    expect(picked.kind === 'ok' ? picked.value.roomId : '').toBe('room-9');
    expect(two.printed).toContain('STEP: pick the desk channel');
  });

  it('[SU-17] a desk that the bridge member is not in, three wrong numbers, no workspace, an unread list and a refused channel are failures that pin no channel (invalid, exceptional)', async () => {
    expect(
      await failureOf({ channels: done([{ roomId: 'room-1', name: 'be-desk', joined: false }]) }),
    ).toContain('the bridge member is not in the channel be-desk');
    expect(
      await failureOf({
        channels: done([...CHANNELS, { roomId: 'room-9', name: 'old-desk', joined: true }]),
        answers: { [NUMBER]: ['0', 'x', ''] },
      }),
    ).toBe('no number of the list was typed');
    expect(await failureOf({ workspaces: done([]) })).toBe(
      'the chat shows the bridge member no workspace',
    );
    expect(await failureOf({ channels: failed('offline') })).toBe('offline');
    expect(await failureOf({ channels: done([]), make: () => failed('name taken') })).toBe(
      'name taken',
    );
    expect(await failureOf({ channels: done([]), make: () => done({}) })).toBe(
      'the chat made no channel better-effect-desk',
    );
  });

  it('[SU-11] with no terminal, no GitHub login or a failed sign-in the setup fails with the cause (exceptional)', async () => {
    expect(await failureOf({ noTerminal: true })).toBe('no terminal to ask');
    expect(await failureOf({ login: failed('gh names no GitHub login') })).toBe(
      'gh names no GitHub login',
    );
    expect(await failureOf({ signIn: failed('access_denied') })).toBe('access_denied');
  });

  it('[SU-12] when nobody posts the code the setup fails, keeps the channel and pins no owner (exceptional)', async () => {
    const run = world({ pages: [page([])] });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? '' : messageOf(config)).toBe(
      'nobody posted the code in the channel within the time limit',
    );
    expect(savedConfig(run.home)).not.toHaveProperty('ownerId');
    expect(savedConfig(run.home)).toMatchObject({ roomId: 'room-1' });
  });

  it('[SU-13] a config file that is not JSON and a channel that cannot be read are failures (exceptional)', async () => {
    const broken = world({});
    writeFileSync(path.join(broken.home, FILES.config), '{');
    expect((await readyConfig(broken.input)).kind).toBe('failure');
    expect(await failureOf({ pages: [failed('offline')] })).toBe('offline');
  });

  it('[SU-14] the setup model reads an address out of a paste, a number out of an answer and names out of a list (valid, invalid)', () => {
    expect(addressOf(`  "${ADDRESS}".`)).toBe(ADDRESS);
    expect(addressOf('no address here')).toBe('');
    expect(choiceOf(' 2 ', 3)).toBe(1);
    expect(choiceOf('4', 3)).toBeUndefined();
    expect(choiceOf('1e1', 30)).toBeUndefined();
    expect(
      namedOf([{ roomId: 'r', name: 'n', joined: false }, { name: 'x' }, 7], 'roomId'),
    ).toEqual([{ id: 'r', name: 'n', joined: false }]);
    expect(namedOf([{ workspaceId: 'w' }], 'workspaceId')).toEqual([
      { id: 'w', name: 'w', joined: true },
    ]);
    expect(menuOf([{ id: 'r', name: 'n', joined: true }])).toEqual(['  1. n']);
    const items = namedOf(
      [
        { roomId: 'a', name: 'be-desk' },
        { roomId: 'b', name: 'desk' },
        { roomId: 'c', name: 'desktop' },
      ],
      'roomId',
    );
    expect(roleChannels(items, 'desk').map((item) => item.id)).toEqual(['a', 'b']);
    expect(channelName('Better_Effect/effect', 'desk')).toBe('better-effect-desk');
    expect(channelName('/effect', 'desk')).toBe('desk');
    expect(channelName(`${'a'.repeat(60)}/x`, 'runners')).toHaveLength(40);
  });

  it('[SU-15] the setup model keeps only filled text answers and finds the first poster of the code (valid, invalid)', () => {
    expect(answersOf({ a: ' x ', b: '', c: 3 })).toEqual({ a: 'x' });
    expect(answersOf('text')).toEqual({});
    expect(withAnswer({ a: 'x' }, 'b', ' ')).toEqual({ a: 'x' });
    expect(unanswered({ a: 'x' }, ['a', 'b'])).toEqual(['b']);
    expect(pairedAuthor([message(2, 'u2', CODE), message(1, 'u1', CODE)], CODE)).toBe('u1');
    expect(pairedAuthor([message(1, 'u1', '')], '')).toBeUndefined();
  });
});
