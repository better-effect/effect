import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { FILES } from '../src/config.ts';
import type { ChatToken } from '../src/model/oauth.ts';
import { answersOf, pairedAuthor, unanswered, withAnswer } from '../src/model/setup.ts';
import { done, failed, messageOf } from '../src/model/types.ts';
import type { ChatEntry, ChatPage, Outcome } from '../src/model/types.ts';
import { readyConfig } from '../src/setup.ts';
import type { SetupInput } from '../src/setup.ts';

const CODE = 'a1b2c3d4e5f6';
const GITHUB_TOKEN = 'github_pat_11ABCDEFG0123456789_abcdef';
const TOKEN: ChatToken = {
  accessToken: 'a1',
  refreshToken: 'r1',
  tokenEndpoint: 'https://auth.example/token',
  clientId: 'client-1',
  resource: 'https://chat.example/mcp',
};
const ANSWERS: Readonly<Record<string, string>> = {
  'The https address of the MCP endpoint of the chat: ': 'https://chat.example/mcp',
  'The id of the channel for the question desk: ': 'room-1',
  'The repository of the team, as owner/name: ': 'better-effect/effect',
  'The fine-grained GitHub token (the input is hidden): ': GITHUB_TOKEN,
};

interface World {
  readonly input: SetupInput;
  readonly home: string;
  readonly questions: { question: string; secret: boolean }[];
  readonly printed: string[];
  readonly signIns: string[];
}

interface Setup {
  readonly answers?: Readonly<Record<string, string>>;
  readonly pages?: readonly Outcome<ChatPage>[];
  readonly login?: Outcome<string>;
  readonly signIn?: Outcome<ChatToken>;
  readonly noTerminal?: boolean;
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
  const pages = [...(setup.pages ?? [page([]), page([message(4, 'user-owner', CODE)])])];
  const answers = setup.answers ?? ANSWERS;
  const input: SetupInput = {
    home,
    print: (line) => printed.push(line),
    ask: async (question, secret) => {
      questions.push({ question, secret });
      return Promise.resolve(
        setup.noTerminal === true ? failed('no terminal to ask') : done(answers[question] ?? ''),
      );
    },
    code: () => CODE,
    sleep: async () => Promise.resolve(),
    running: () => true,
    login: async () => Promise.resolve(setup.login ?? done('owner')),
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
    }),
  };
  return { input, home, questions, printed, signIns };
}

function savedConfig(home: string): unknown {
  return JSON.parse(readFileSync(path.join(home, FILES.config), 'utf8'));
}

describe('one-command setup: unit tests generated from this BDD description: Given a home folder of the bridge that is empty, half filled or complete, When the owner runs the bridge, Then the bridge asks only for what is missing, signs in to the chat, keeps the GitHub token in a private file, pins the member who posted the pairing code as the owner, and a wrong answer or a missing terminal is a failure that leaves no broken config', () => {
  it('[SU-01] an empty home asks three questions and the token, signs in, pairs and saves the config (valid)', async () => {
    const run = world({});
    const config = await readyConfig(run.input);
    expect(config.kind).toBe('ok');
    expect(run.questions.map((asked) => asked.secret)).toEqual([false, false, false, true]);
    expect(run.signIns).toEqual(['https://chat.example/mcp']);
    expect(savedConfig(run.home)).toEqual({
      endpoint: 'https://chat.example/mcp',
      roomId: 'room-1',
      repository: 'better-effect/effect',
      ownerLogin: 'owner',
      ownerId: 'user-owner',
    });
    expect(readFileSync(path.join(run.home, FILES.githubToken), 'utf8').trim()).toBe(GITHUB_TOKEN);
    expect(run.printed).toContain(`    ${CODE}`);
  });

  it('[SU-02] the config and the GitHub token are files for the owner only (valid)', async () => {
    const run = world({});
    await readyConfig(run.input);
    const PRIVATE = 0o600;
    const OTHERS = 0o077;
    for (const name of [FILES.config, FILES.githubToken]) {
      expect(statSync(path.join(run.home, name)).mode & OTHERS).toBe(0);
      expect(statSync(path.join(run.home, name)).mode & PRIVATE).toBe(PRIVATE);
    }
  });

  it('[SU-03] a complete home asks nothing, signs in nowhere and reads no channel (valid)', async () => {
    const run = world({ pages: [failed('the channel is not read')] });
    writeFileSync(
      path.join(run.home, FILES.config),
      JSON.stringify({
        endpoint: 'https://chat.example/mcp',
        roomId: 'room-1',
        repository: 'better-effect/effect',
        ownerLogin: 'owner',
        ownerId: 'user-owner',
      }),
    );
    writeFileSync(path.join(run.home, FILES.githubToken), `${GITHUB_TOKEN}\n`);
    writeFileSync(path.join(run.home, FILES.chatToken), JSON.stringify(TOKEN));
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? config.value.ownerId : '').toBe('user-owner');
    expect(run.questions).toEqual([]);
    expect(run.signIns).toEqual([]);
  });

  it('[SU-04] a half filled home asks only for what is missing (valid)', async () => {
    const run = world({});
    writeFileSync(
      path.join(run.home, FILES.config),
      JSON.stringify({ endpoint: 'https://chat.example/mcp', repository: 'better-effect/effect' }),
    );
    writeFileSync(path.join(run.home, FILES.chatToken), JSON.stringify(TOKEN));
    const config = await readyConfig(run.input);
    expect(config.kind).toBe('ok');
    expect(run.questions.map((asked) => asked.question)).toEqual([
      'The id of the channel for the question desk: ',
      'The fine-grained GitHub token (the input is hidden): ',
    ]);
    expect(run.signIns).toEqual([]);
  });

  it('[SU-05] a message of another text, of an earlier time or with no author does not pair (invalid)', async () => {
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

  it('[SU-06] an http endpoint is refused and nothing is saved (invalid)', async () => {
    const run = world({
      answers: {
        ...ANSWERS,
        'The https address of the MCP endpoint of the chat: ': 'http://x/mcp',
      },
    });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? '' : messageOf(config)).toBe(
      'the endpoint is not an https address',
    );
    expect(existsSync(path.join(run.home, FILES.config))).toBe(false);
    expect(run.signIns).toEqual([]);
  });

  it('[SU-07] an answer that is no GitHub token is refused and no token file is written (invalid)', async () => {
    const run = world({
      answers: { ...ANSWERS, 'The fine-grained GitHub token (the input is hidden): ': 'nope' },
    });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? '' : messageOf(config)).toBe('that is not a GitHub token');
    expect(existsSync(path.join(run.home, FILES.githubToken))).toBe(false);
  });

  it('[SU-08] with no terminal, no GitHub login or a failed sign-in the setup fails with the cause (exceptional)', async () => {
    const mute = await readyConfig(world({ noTerminal: true }).input);
    expect(mute.kind === 'ok' ? '' : messageOf(mute)).toBe('no terminal to ask');
    const anonymous = await readyConfig(world({ login: failed('gh names no GitHub login') }).input);
    expect(anonymous.kind === 'ok' ? '' : messageOf(anonymous)).toBe('gh names no GitHub login');
    const denied = await readyConfig(world({ signIn: failed('access_denied') }).input);
    expect(denied.kind === 'ok' ? '' : messageOf(denied)).toBe('access_denied');
  });

  it('[SU-09] when nobody posts the code the setup fails and pins no owner (exceptional)', async () => {
    const run = world({ pages: [page([])] });
    const config = await readyConfig(run.input);
    expect(config.kind === 'ok' ? '' : messageOf(config)).toBe(
      'nobody posted the code in the channel within the time limit',
    );
    expect(savedConfig(run.home)).not.toHaveProperty('ownerId');
  });

  it('[SU-10] a config file that is not JSON and a channel that cannot be read are failures (exceptional)', async () => {
    const broken = world({});
    writeFileSync(path.join(broken.home, FILES.config), '{');
    expect((await readyConfig(broken.input)).kind).toBe('failure');
    const offline = await readyConfig(world({ pages: [failed('offline')] }).input);
    expect(offline.kind === 'ok' ? '' : messageOf(offline)).toBe('offline');
  });

  it('[SU-11] the setup model keeps only filled text answers and finds the first poster of the code (valid, invalid)', () => {
    expect(answersOf({ a: ' x ', b: '', c: 3 })).toEqual({ a: 'x' });
    expect(answersOf('text')).toEqual({});
    expect(withAnswer({ a: 'x' }, 'b', ' ')).toEqual({ a: 'x' });
    expect(unanswered({ a: 'x' }, ['a', 'b'])).toEqual(['b']);
    expect(pairedAuthor([message(2, 'u2', CODE), message(1, 'u1', CODE)], CODE)).toBe('u1');
    expect(pairedAuthor([message(1, 'u1', '')], '')).toBeUndefined();
  });
});
