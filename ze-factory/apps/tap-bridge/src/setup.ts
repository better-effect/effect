import path from 'node:path';
import { pid } from 'node:process';
import { makeDirectory, parseJson } from '@better-effect/tools-io';
import { readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { newEntries } from './bridge.ts';
import { FILES, PAIR_TRIES, POLL_MS } from './config.ts';
import { stepOf } from './model/guide.ts';
import { localConfigOf } from './model/local-config.ts';
import type { LocalConfig } from './model/local-config.ts';
import type { ChatToken } from './model/oauth.ts';
import { isToken } from './model/session-files.ts';
import {
  answersOf,
  ASKED,
  pairedAuthor,
  QUESTIONS,
  unanswered,
  withAnswer,
} from './model/setup.ts';
import type { Answers } from './model/setup.ts';
import { done, failed } from './model/types.ts';
import type { ChatPort, Outcome } from './model/types.ts';

export interface SetupInput {
  readonly home: string;
  readonly print: (line: string) => void;
  readonly ask: (question: string, secret: boolean) => Promise<Outcome<string>>;
  readonly code: () => string;
  readonly sleep: (ms: number) => Promise<void>;
  readonly running: () => boolean;
  readonly login: () => Promise<Outcome<string>>;
  readonly signIn: (endpoint: string) => Promise<Outcome<ChatToken>>;
  readonly saveToken: (file: string, token: ChatToken) => Promise<Outcome<void>>;
  readonly chat: (config: LocalConfig) => ChatPort;
}

const PENDING = 'pending';

async function stored(file: string): Promise<Outcome<Answers>> {
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (text.value === undefined) return done({});
  const parsed = parseJson(text.value);
  return parsed.kind === 'ok' ? done(answersOf(parsed.value)) : failed(`${file} is not JSON`);
}

async function asked(input: SetupInput, start: Answers): Promise<Outcome<Answers>> {
  let answers = start;
  for (const key of unanswered(answers, ASKED)) {
    for (const line of stepOf(key)) input.print(line);
    const answer = await input.ask(QUESTIONS[key] ?? `${key}: `, false);
    if (answer.kind !== 'ok') return answer;
    answers = withAnswer(answers, key, answer.value);
  }
  if (unanswered(answers, ['ownerLogin']).length > 0) {
    const login = await input.login();
    if (login.kind !== 'ok') return login;
    answers = withAnswer(answers, 'ownerLogin', login.value);
  }
  return done(answers);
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

async function saved(file: string, answers: Answers): Promise<Outcome<void>> {
  return writeAtomicFile(file, `${JSON.stringify(answers, null, 2)}\n`, pid)({});
}

interface Draft {
  readonly answers: Answers;
  readonly config: LocalConfig;
}

async function draftOf(input: SetupInput, file: string): Promise<Outcome<Draft>> {
  const start = await stored(file);
  if (start.kind !== 'ok') return start;
  const answers = await asked(input, start.value);
  if (answers.kind !== 'ok') return answers;
  const config = localConfigOf({ ownerId: PENDING, ...answers.value });
  if (config.kind !== 'ok') return config;
  const kept = answers.value === start.value ? done(undefined) : await saved(file, answers.value);
  return kept.kind === 'ok' ? done({ answers: answers.value, config: config.value }) : kept;
}

export async function readyConfig(input: SetupInput): Promise<Outcome<LocalConfig>> {
  const made = makeDirectory(input.home);
  if (made.kind !== 'ok') return made;
  const file = path.join(input.home, FILES.config);
  const draft = await draftOf(input, file);
  if (draft.kind !== 'ok') return draft;
  const { answers, config } = draft.value;
  const token = await tokenReady(input, config.repository);
  if (token.kind !== 'ok') return token;
  const signed = await signedIn(input, config.endpoint);
  if (signed.kind !== 'ok') return signed;
  if (unanswered(answers, ['ownerId']).length === 0) return done(config);
  const owner = await paired(input, config);
  if (owner.kind !== 'ok') return owner;
  const full = withAnswer(answers, 'ownerId', owner.value);
  const kept = await saved(file, full);
  return kept.kind === 'ok' ? localConfigOf(full) : kept;
}
