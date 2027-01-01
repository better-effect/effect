import type { BoardComment, Flow, IssueFacts, PullFacts } from '../model/types.ts';

export interface ResponseLike {
  readonly status: number;
  readonly headers: { readonly get: (name: string) => string | null };
  readonly json: () => Promise<unknown>;
}

export interface FetchInit {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly cache: 'no-store';
  readonly redirect: 'error';
}

export type FetchLike = (url: string, init: FetchInit) => Promise<ResponseLike>;

export interface RateLimit {
  readonly remaining: number;
  readonly limit: number;
  readonly resetAt: number | undefined;
}

export type ReadFailure =
  | { readonly kind: 'token' }
  | { readonly kind: 'limit'; readonly status: number; readonly resetAt: number | undefined }
  | { readonly kind: 'network'; readonly message: string }
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'answer'; readonly message: string };

export interface ReadStatus {
  readonly lastOkAt: number | undefined;
  readonly failure: ReadFailure | undefined;
  readonly limit: RateLimit | undefined;
  readonly nextAt: number | undefined;
  readonly failures: number;
}

export interface EtagMemory {
  readonly url: string;
  readonly etag: string;
}

export interface ReaderMemory {
  readonly truncated?: boolean;
  readonly flow?: Flow;
  readonly comments: readonly BoardComment[];
  readonly pulls: readonly PullFacts[];
  readonly issues: readonly IssueFacts[];
  readonly sweepLog: number;
  readonly questionsWaiting: number | undefined;
  readonly pullsTotal: number | undefined;
  readonly etag: EtagMemory | undefined;
  readonly lastFullAt: number | undefined;
  readonly lastGraphAt: number | undefined;
  readonly status: ReadStatus;
}

export interface ReadDeps {
  readonly fetch: FetchLike;
  readonly now: () => number;
  readonly apiRoot: string;
}

export interface StoredBoard {
  readonly truncated?: boolean;
  readonly comments: readonly BoardComment[];
  readonly lastFullAt: number | undefined;
  readonly lastOkAt: number | undefined;
}

export interface CommentStore {
  readonly load: () => Promise<StoredBoard>;
  readonly save: (board: StoredBoard) => Promise<void>;
}

export interface PollDeps {
  readonly fetch: FetchLike;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
  readonly visible: () => boolean;
  readonly running: () => boolean;
  readonly publish: (memory: ReaderMemory) => void;
  readonly apiRoot: string;
  readonly store: CommentStore;
}

export type ReadKind = 'full' | 'delta';
export type BoardStatus = 'LIVE' | 'STALE' | 'ERROR';
