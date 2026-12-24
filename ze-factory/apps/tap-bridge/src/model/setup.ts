import { isBoolean, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import type { ChatEntry } from './types.ts';

export type Answers = Readonly<Record<string, string>>;

export const QUESTIONS: Answers = Object.freeze({
  endpoint: 'Paste the address here: ',
  repository: 'Repository (owner/name): ',
  choice: 'Type the number. Press Enter: ',
});

export interface Named {
  readonly id: string;
  readonly name: string;
  readonly joined: boolean;
}

const ADDRESS: Readonly<RegExp> = Object.freeze(/https:\/\/[^\s"'<>]+/u);

export function addressOf(text: string): string {
  const found = ADDRESS.exec(text)?.[0] ?? '';
  return found.replace(/[.,;)]+$/u, '').replace(/\/+$/u, '');
}

export function namedOf(values: readonly unknown[], key: string): readonly Named[] {
  return values.flatMap((value) => {
    const id = propertyOf(value, key, isString) ?? '';
    const name = propertyOf(value, 'name', isString) ?? id;
    if (id === '') return [];
    return [{ id, name, joined: propertyOf(value, 'joined', isBoolean) !== false }];
  });
}

export const ROLES: readonly string[] = Object.freeze(['desk', 'status', 'runners']);
const NAME_MAX = 40;

export function roleChannels(items: readonly Named[], role: string): readonly Named[] {
  return items.filter((item) => item.name === role || item.name.endsWith(`-${role}`));
}

export function channelName(repository: string, role: string): string {
  const owner = (repository.split('/')[0] ?? '').toLowerCase();
  const slug = owner.replaceAll(/[^a-z0-9]+/gu, '-').replaceAll(/^-+|-+$/gu, '');
  const prefix = slug.slice(0, NAME_MAX - role.length - 1).replace(/-+$/u, '');
  return prefix === '' ? role : `${prefix}-${role}`;
}

export function menuOf(items: readonly Named[]): readonly string[] {
  return items.map(
    (item, index) =>
      `  ${String(index + 1)}. ${item.name}${item.joined ? '' : '   (the bridge member is not in it yet)'}`,
  );
}

export function choiceOf(answer: string, count: number): number | undefined {
  const text = answer.trim();
  if (!/^\d{1,4}$/u.test(text)) return undefined;
  const chosen = Number(text);
  return chosen >= 1 && chosen <= count ? chosen - 1 : undefined;
}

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
