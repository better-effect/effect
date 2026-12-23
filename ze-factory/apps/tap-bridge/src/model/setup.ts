import { isRecord, isString } from '@better-effect/kernel/guards';
import type { ChatEntry } from './types.ts';

export type Answers = Readonly<Record<string, string>>;

export const ASKED: readonly string[] = Object.freeze(['endpoint', 'roomId', 'repository']);

export const QUESTIONS: Answers = Object.freeze({
  endpoint: 'The https address of the MCP endpoint of the chat: ',
  roomId: 'The id of the channel for the question desk: ',
  repository: 'The repository of the team, as owner/name: ',
  githubToken: 'The fine-grained GitHub token (the input is hidden): ',
});

export const TOKEN_HELP: readonly string[] = Object.freeze([
  'The session needs a fine-grained GitHub token for one repository:',
  'Issues read and write, Contents read, and no other permission.',
  'Make it at https://github.com/settings/personal-access-tokens/new',
]);

export const PAIR_HELP: readonly string[] = Object.freeze([
  'Post this code in the channel, as yourself, as one message with no other text:',
  'The bridge then takes orders only from the member who posted it.',
]);

export function answersOf(value: unknown): Answers {
  if (!isRecord(value)) return {};
  const kept: [string, string][] = [];
  for (const [key, found] of Object.entries(value)) {
    if (isString(found) && found.trim() !== '') kept.push([key, found.trim()]);
  }
  return Object.fromEntries(kept);
}

export function withAnswer(answers: Answers, key: string, value: string): Answers {
  return value.trim() === '' ? answers : { ...answers, [key]: value.trim() };
}

export function unanswered(answers: Answers, keys: readonly string[]): readonly string[] {
  return keys.filter((key) => (answers[key] ?? '') === '');
}

export function pairedAuthor(entries: readonly ChatEntry[], code: string): string | undefined {
  if (code.trim() === '') return undefined;
  const first = entries
    .filter((entry) => entry.kind === 'message' && entry.text.trim() === code)
    .toSorted((left, right) => left.seq - right.seq)
    .at(0);
  const author = first?.authorId ?? '';
  return author === '' ? undefined : author;
}
