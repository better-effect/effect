import type { Op } from '@better-effect/kernel';

export type Ownership = 'own' | 'lost' | 'unknown';
export type LaunchCause =
  | 'session-not-ready'
  | 'session-lost'
  | 'prompt-not-accepted'
  | 'prompt-not-delivered'
  | 'send-unverified'
  | 'blocked-dialog'
  | 'ownership-lost'
  | 'unsafe-line'
  | 'start-needs-person'
  | 'start-exited';
export type DialogOutcome =
  | { readonly kind: 'released' }
  | { readonly kind: 'denied'; readonly prompt: string }
  | { readonly kind: 'still-blocked' }
  | { readonly kind: 'waiting-person'; readonly since: number }
  | { readonly kind: 'failed'; readonly cause: 'blocked-dialog' };
export type SendOutcome =
  | { readonly kind: 'started'; readonly beat: true }
  | { readonly kind: 'waiting'; readonly why: string }
  | { readonly kind: 'blocked'; readonly dialog: DialogOutcome }
  | { readonly kind: 'failed'; readonly cause: LaunchCause; readonly reason?: string };
export interface OrderOverride {
  readonly line: { readonly line: string; readonly proof: string };
  readonly file: string;
}
export interface BegunSend {
  readonly turn: number | undefined;
}
export interface FollowSend {
  readonly onSend?: (turn: number | undefined) => Op<void>;
  readonly begun?: BegunSend | undefined;
}
export interface SendInput {
  readonly slot: string;
  readonly ownership: Ownership;
  readonly coreId: string | undefined;
  readonly order?: OrderOverride;
}
