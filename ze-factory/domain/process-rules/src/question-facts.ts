import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
export interface NamedQuestion {
  readonly id: string;
  readonly issue: string;
}
export interface AskFacts {
  readonly kind: 'question' | 'act' | 'merge';
  readonly at: string;
  readonly url: string;
  readonly title: string;
  readonly id: string | undefined;
  readonly never: string | undefined;
  readonly waitsFor?: NamedQuestion;
}
export interface ReplyFacts {
  readonly kind: 'answer' | 'settled';
  readonly at: string;
  readonly url: string;
  readonly body: string;
  readonly edited: boolean;
}
export interface QuestionFacts {
  readonly asks: readonly AskFacts[];
  readonly replies: readonly ReplyFacts[];
}
export const questionFactsOf: (comments: readonly TrackerComment[]) => QuestionFacts = () =>
  notImplemented();
export const endedQuestionOf: (
  reply: Pick<ReplyFacts, 'kind' | 'body'>,
) => string | undefined = () => notImplemented();
export const openQuestionsOf: (comments: readonly TrackerComment[]) => readonly AskFacts[] = () =>
  notImplemented();
export const asksLeftOf: (
  comments: readonly TrackerComment[],
  since: number,
) => readonly AskFacts[] = () => notImplemented();
export const newestEndOf: (comments: readonly TrackerComment[]) => string | undefined = () =>
  notImplemented();
export const gateNamedIn: (title: string, gates: readonly string[]) => string | undefined = () =>
  notImplemented();
