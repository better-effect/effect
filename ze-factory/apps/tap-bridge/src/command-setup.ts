import path from 'node:path';
import { pid } from 'node:process';
import { execOf, writeAtomicFile } from '@better-effect/zf-host-node';
import type { Environment } from '@better-effect/zf-model';
import { done, failed } from './model/types.ts';
import type { Outcome } from './model/types.ts';
import { chatClient } from './chat-client.ts';
import type { ChatLists, ChatPort } from './model/types.ts';
import type { TokenSource } from './chat-client.ts';
import { isOwner } from './model/local-config.ts';
import type { LocalConfig } from './model/local-config.ts';
import { readyConfig } from './setup.ts';
import { signIn } from './sign-in.ts';
import { saveToken } from './token-source.ts';
import { spoolName } from './model/hook.ts';
import { summaryOf } from './model/session-files.ts';
import { DECISION_LABELS, FILES, GH_TIMEOUT_MS, QUESTION_LABELS, START_SESSION } from './config.ts';

export interface CommandInput {
  readonly home: string;
  readonly env: Environment;
  readonly print: (line: string) => void;
  readonly log: (line: string) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly running: () => boolean;
  readonly ask: (question: string, secret: boolean) => Promise<Outcome<string>>;
  readonly code: () => string;
}

async function countOf(
  input: CommandInput,
  repository: string,
  labels: readonly string[],
): Promise<number | undefined> {
  const listed = await execOf(input.env)({
    command: 'gh',
    args: [
      'issue',
      'list',
      '-R',
      repository,
      '--state',
      'open',
      '--limit',
      '500',
      ...labels.flatMap((label) => ['--label', label]),
      '--json',
      'number',
      '--jq',
      'length',
    ],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (listed.kind !== 'ok' || listed.value.code !== 0) return undefined;
  const count = Number(listed.value.stdout.trim());
  return Number.isInteger(count) ? count : undefined;
}

export async function announce(input: CommandInput, config: LocalConfig): Promise<void> {
  const [questions, decisions] = await Promise.all([
    countOf(input, config.repository, QUESTION_LABELS),
    countOf(input, config.repository, DECISION_LABELS),
  ]);
  const text = summaryOf(questions, decisions);
  for (const line of ['', ...text.split('\n')]) input.print(line);
  const session = `${START_SESSION}-${input.code()}`;
  const file = path.join(input.home, FILES.spool, spoolName(0, session));
  const event = { session_id: session, last_assistant_message: text };
  await writeAtomicFile(file, JSON.stringify(event), pid)({});
}

async function loginOf(input: CommandInput): Promise<Outcome<string>> {
  const who = await execOf(input.env)({
    command: 'gh',
    args: ['api', 'user', '--jq', '.login'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (who.kind !== 'ok') return who;
  const login = who.value.stdout.trim();
  return who.value.code === 0 && login !== ''
    ? done(login)
    : failed('gh names no GitHub login: run gh auth login first');
}

export async function loginToken(input: CommandInput): Promise<Outcome<string>> {
  const told = await execOf(input.env)({
    command: 'gh',
    args: ['auth', 'token'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (told.kind !== 'ok') return told;
  return done(told.value.code === 0 ? told.value.stdout.trim() : '');
}

async function repositoryOf(input: CommandInput): Promise<Outcome<string>> {
  const seen = await execOf(input.env)({
    command: 'gh',
    args: ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (seen.kind !== 'ok') return seen;
  return done(seen.value.code === 0 ? seen.value.stdout.trim() : '');
}

export async function ownerRuns(input: CommandInput, config: LocalConfig): Promise<Outcome<void>> {
  const login = await loginOf(input);
  if (login.kind !== 'ok') return login;
  return isOwner(login.value, config)
    ? done(undefined)
    : failed('only the owner of the repository runs the chat bridge');
}

export function chatOf(config: LocalConfig, token: TokenSource): ChatPort & ChatLists {
  return chatClient({
    endpoint: config.endpoint,
    roomId: config.roomId,
    timelineId: config.timelineId,
    token,
  });
}

export async function setUp(
  input: CommandInput,
  token: TokenSource,
): Promise<Outcome<LocalConfig>> {
  return readyConfig({
    home: input.home,
    print: input.print,
    ask: input.ask,
    code: input.code,
    sleep: input.sleep,
    running: input.running,
    login: async () => loginOf(input),
    repository: async () => repositoryOf(input),
    signIn: async (endpoint) => signIn(endpoint, input.print)({}),
    saveToken,
    chat: (config) => chatOf(config, token),
  });
}

export async function works(
  input: CommandInput,
  command: string,
  args: readonly string[],
): Promise<boolean> {
  const ran = await execOf(input.env)({ command, args: [...args], timeout: GH_TIMEOUT_MS })({});
  return ran.kind === 'ok' && ran.value.code === 0;
}
