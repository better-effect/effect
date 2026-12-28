import { causeOf, err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';

export interface Failure {
  readonly message: string;
}

export type Outcome<A> = Result<A, Failure>;

export function done<A>(value: A): Outcome<A> {
  return ok(value);
}

export function failed(message: string): Outcome<never> {
  return err({ message });
}

export function messageOf(outcome: Exclude<Outcome<unknown>, { readonly kind: 'ok' }>): string {
  return outcome.kind === 'failure' ? outcome.error.message : errorMessage(causeOf(outcome));
}

export interface ChatEntry {
  readonly seq: number;
  readonly messageId: string;
  readonly kind: string;
  readonly authorId: string | undefined;
  readonly text: string;
}

export interface ChatPage {
  readonly entries: readonly ChatEntry[];
  readonly more: boolean;
}

export interface Posted {
  readonly messageId: string;
  readonly askedAgent: boolean;
}

export interface ChatPort {
  readonly read: (after: number) => Promise<Outcome<ChatPage>>;
  readonly post: (text: string, key: string) => Promise<Outcome<Posted>>;
}

export interface ChatLists {
  readonly list: (tool: string, args: unknown) => Promise<Outcome<readonly unknown[]>>;
  readonly make: (tool: string, args: unknown) => Promise<Outcome<unknown>>;
}

export interface BridgeState {
  readonly after: number | undefined;
  readonly own: readonly string[];
  readonly seen?: Seen;
  readonly events?: number | undefined;
  readonly traces?: number | undefined;
}

export interface Seen {
  readonly session: string;
  readonly line: number;
}

export const EMPTY_STATE: BridgeState = Object.freeze({ after: undefined, own: Object.freeze([]) });

export interface Reply {
  readonly id: string;
  readonly session: string;
  readonly text: string;
  readonly next?: number;
}

export interface SpoolPort {
  readonly list: (seen?: Seen) => Promise<Outcome<readonly Reply[]>>;
  readonly remove: (id: string) => Promise<Outcome<void>>;
}

export interface TerminalPort {
  readonly tend?: () => Promise<Outcome<void>>;
  readonly send: (text: string) => Promise<Outcome<void>>;
}

export interface BridgeLog {
  readonly line: (text: string) => void;
}
