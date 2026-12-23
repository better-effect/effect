import path from 'node:path';
import { pid } from 'node:process';
import { makeDirectory, parseJson } from '@better-effect/tools-io';
import { readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { newEntries } from './bridge.ts';
import {
  CHANNELS_TOOL,
  CHOICE_TRIES,
  FILES,
  PAIR_TRIES,
  POLL_MS,
  WORKSPACES_TOOL,
} from './config.ts';
import { stepOf } from './model/guide.ts';
import { localConfigOf } from './model/local-config.ts';
import type { LocalConfig } from './model/local-config.ts';
import type { ChatToken } from './model/oauth.ts';
import { isToken } from './model/session-files.ts';
import {
  addressOf,
  answersOf,
  choiceOf,
  menuOf,
  namedOf,
  pairedAuthor,
  QUESTIONS,
  unanswered,
  withAnswer,
} from './model/setup.ts';
import type { Answers, Named } from './model/setup.ts';
import { done, failed } from './model/types.ts';
import type { ChatLists, ChatPort, Outcome } from './model/types.ts';

export interface SetupInput {
  readonly home: string;
  readonly print: (line: string) => void;
  readonly ask: (question: string, secret: boolean) => Promise<Outcome<string>>;
  readonly code: () => string;
  readonly sleep: (ms: number) => Promise<void>;
  readonly running: () => boolean;
  readonly login: () => Promise<Outcome<string>>;
  readonly repository: () => Promise<Outcome<string>>;
  readonly signIn: (endpoint: string) => Promise<Outcome<ChatToken>>;
  readonly saveToken: (file: string, token: ChatToken) => Promise<Outcome<void>>;
  readonly chat: (config: LocalConfig) => ChatPort & ChatLists;
}

const PENDING = 'pending';

async function stored(file: string): Promise<Outcome<Answers>> {
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (text.value === undefined) return done({});
  const parsed = parseJson(text.value);
  return parsed.kind === 'ok' ? done(answersOf(parsed.value)) : failed(`${file} is not JSON`);
}

async function saved(file: string, answers: Answers): Promise<Outcome<void>> {
  return writeAtomicFile(file, `${JSON.stringify(answers, null, 2)}\n`, pid)({});
}

async function answered(input: SetupInput, key: string): Promise<Outcome<string>> {
  for (const line of stepOf(key)) input.print(line);
  return input.ask(QUESTIONS[key] ?? `${key}: `, false);
}

async function addressed(input: SetupInput, start: Answers): Promise<Outcome<Answers>> {
  if (unanswered(start, ['endpoint']).length === 0) return done(start);
  const pasted = await answered(input, 'endpoint');
  if (pasted.kind !== 'ok') return pasted;
  const address = addressOf(pasted.value);
  return address === ''
    ? failed('that text holds no https address: press "Copy URL" in the chat app and paste again')
    : done(withAnswer(start, 'endpoint', address));
}

async function placed(input: SetupInput, start: Answers): Promise<Outcome<Answers>> {
  if (unanswered(start, ['repository']).length === 0) return done(start);
  const found = await input.repository();
  if (found.kind === 'ok' && found.value !== '') {
    return done(withAnswer(start, 'repository', found.value));
  }
  const typed = await answered(input, 'repository');
  return typed.kind === 'ok' ? done(withAnswer(start, 'repository', typed.value)) : typed;
}

async function owned(input: SetupInput, start: Answers): Promise<Outcome<Answers>> {
  if (unanswered(start, ['ownerLogin']).length === 0) return done(start);
  const login = await input.login();
  return login.kind === 'ok' ? done(withAnswer(start, 'ownerLogin', login.value)) : login;
}

async function asked(input: SetupInput, start: Answers): Promise<Outcome<Answers>> {
  const address = await addressed(input, start);
  if (address.kind !== 'ok') return address;
  const place = await placed(input, address.value);
  return place.kind === 'ok' ? owned(input, place.value) : place;
}

async function tokenReady(input: SetupInput, repository: string): Promise<Outcome<void>> {
  const file = path.join(input.home, FILES.githubToken);
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (isToken((text.value ?? '').trim())) return done(undefined);
  for (const line of stepOf('githubToken')) input.print(line);
  input.print(`  The repository of the team is ${repository}.`);
  const answer = await input.ask(QUESTIONS['githubToken'] ?? '', true);
  if (answer.kind !== 'ok') return answer;
  if (!isToken(answer.value)) return failed('that is not a GitHub token');
  return writeAtomicFile(file, `${answer.value}\n`, pid)({});
}

async function signedIn(input: SetupInput, endpoint: string): Promise<Outcome<void>> {
  const file = path.join(input.home, FILES.chatToken);
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (text.value !== undefined) return done(undefined);
  for (const line of stepOf('signIn')) input.print(line);
  const token = await input.signIn(endpoint);
  return token.kind === 'ok' ? input.saveToken(file, token.value) : token;
}

async function chosen(
  input: SetupInput,
  step: string,
  items: readonly Named[],
): Promise<Outcome<Named>> {
  const only = items.length === 1 ? items[0] : undefined;
  if (only !== undefined && step === 'workspace') return done(only);
  for (const line of [...stepOf(step), ...menuOf(items)]) input.print(line);
  for (let tries = 0; tries < CHOICE_TRIES; tries += 1) {
    const answer = await input.ask(QUESTIONS['choice'] ?? '', false);
    if (answer.kind !== 'ok') return answer;
    const item = items[choiceOf(answer.value, items.length) ?? -1];
    if (item !== undefined) return done(item);
    input.print(`  That is not a number from 1 to ${String(items.length)}. Try again.`);
  }
  return failed('no number of the list was typed');
}

async function listed(
  lists: ChatLists,
  tool: string,
  args: unknown,
  key: string,
): Promise<Outcome<readonly Named[]>> {
  const found = await lists.list(tool, args);
  if (found.kind !== 'ok') return found;
  const items = namedOf(found.value, key);
  return items.length === 0 ? failed(`the chat shows the bridge member no ${key}`) : done(items);
}

async function roomOf(input: SetupInput, config: LocalConfig): Promise<Outcome<string>> {
  const lists = input.chat(config);
  const workspaces = await listed(lists, WORKSPACES_TOOL, {}, 'workspaceId');
  if (workspaces.kind !== 'ok') return workspaces;
  const workspace = await chosen(input, 'workspace', workspaces.value);
  if (workspace.kind !== 'ok') return workspace;
  const channels = await listed(
    lists,
    CHANNELS_TOOL,
    { workspaceId: workspace.value.id },
    'roomId',
  );
  if (channels.kind !== 'ok') return channels;
  const channel = await chosen(input, 'channel', channels.value);
  if (channel.kind !== 'ok') return channel;
  return channel.value.joined
    ? done(channel.value.id)
    : failed(
        `the bridge member is not in the channel ${channel.value.name}: add that member to the channel in the chat app, then run again`,
      );
}

async function paired(input: SetupInput, config: LocalConfig): Promise<Outcome<string>> {
  const chat = input.chat(config);
  const old = await newEntries(chat, 0);
  if (old.kind !== 'ok') return old;
  let cursor = Math.max(0, ...old.value.map((entry) => entry.seq));
  const code = input.code();
  for (const line of stepOf('pair')) input.print(line);
  input.print(`  THE CODE: ${code}`);
  for (let tries = 0; tries < PAIR_TRIES && input.running(); tries += 1) {
    await input.sleep(POLL_MS);
    const fresh = await newEntries(chat, cursor);
    if (fresh.kind !== 'ok') return fresh;
    const author = pairedAuthor(fresh.value, code);
    if (author !== undefined) return done(author);
    cursor = Math.max(cursor, ...fresh.value.map((entry) => entry.seq));
  }
  return failed('nobody posted the code in the channel within the time limit');
}

function draftConfig(answers: Answers): Outcome<LocalConfig> {
  return localConfigOf({ roomId: PENDING, ownerId: PENDING, ...answers });
}

async function draftOf(input: SetupInput, file: string): Promise<Outcome<Answers>> {
  const start = await stored(file);
  if (start.kind !== 'ok') return start;
  const answers = await asked(input, start.value);
  if (answers.kind !== 'ok') return answers;
  const config = draftConfig(answers.value);
  if (config.kind !== 'ok') return config;
  const kept = answers.value === start.value ? done(undefined) : await saved(file, answers.value);
  return kept.kind === 'ok' ? answers : kept;
}

async function filled(
  file: string,
  start: Answers,
  key: string,
  find: (config: LocalConfig) => Promise<Outcome<string>>,
): Promise<Outcome<Answers>> {
  if (unanswered(start, [key]).length === 0) return done(start);
  const config = draftConfig(start);
  if (config.kind !== 'ok') return config;
  const found = await find(config.value);
  if (found.kind !== 'ok') return found;
  const answers = withAnswer(start, key, found.value);
  const kept = await saved(file, answers);
  return kept.kind === 'ok' ? done(answers) : kept;
}

export async function readyConfig(input: SetupInput): Promise<Outcome<LocalConfig>> {
  const made = makeDirectory(input.home);
  if (made.kind !== 'ok') return made;
  const file = path.join(input.home, FILES.config);
  const draft = await draftOf(input, file);
  if (draft.kind !== 'ok') return draft;
  const config = draftConfig(draft.value);
  if (config.kind !== 'ok') return config;
  const token = await tokenReady(input, config.value.repository);
  if (token.kind !== 'ok') return token;
  const signed = await signedIn(input, config.value.endpoint);
  if (signed.kind !== 'ok') return signed;
  const roomed = await filled(file, draft.value, 'roomId', async (now) => roomOf(input, now));
  if (roomed.kind !== 'ok') return roomed;
  const full = await filled(file, roomed.value, 'ownerId', async (now) => paired(input, now));
  return full.kind === 'ok' ? localConfigOf(full.value) : full;
}
