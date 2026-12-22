import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { CommentStore, FetchLike } from '../reader/types.ts';
import type { BoardError } from './board-error.ts';

export const WAKE_FLOOR_MS = 5000;

export interface HostNode {
  readonly id: string;
}

export interface HostCell {
  textContent: string | null;
  scrollLeft: number;
  getAttribute: (name: string) => string | null;
}

export interface HostEvent {
  readonly target: unknown;
  preventDefault: () => void;
}

export interface HostRegion extends HostNode {
  innerHTML: string;
  hidden: string | boolean;
  focus: () => void;
  scrollIntoView: () => void;
  getAttribute: (name: string) => string | null;
  querySelector: (selector: string) => unknown;
  querySelectorAll: (selector: string) => ArrayLike<HostCell>;
  addEventListener: (type: string, listener: (event: HostEvent) => void) => void;
}

export interface HostSelect extends HostNode {
  innerHTML: string;
  value: string;
}

export interface BoardHost {
  readonly document: {
    querySelector: (selector: string) => unknown;
    readonly body: HostRegion;
    readonly visibilityState: string;
    readonly activeElement: unknown;
    addEventListener: (type: string, listener: () => void) => unknown;
  };
  readonly location: {
    readonly search: string;
    readonly hash: string;
    readonly href: string;
    readonly origin: string;
  };
  readonly history: { replaceState: (state: null, unused: string, url: URL) => void };
  readonly Date: { now: () => number };
  readonly HTMLElement: abstract new (...args: never[]) => HostRegion;
  readonly HTMLSelectElement: abstract new (...args: never[]) => HostSelect;
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (id: number | undefined) => void;
  setInterval: (run: () => void, ms: number) => number;
  clearInterval: (id: number | undefined) => void;
  readonly fetch: FetchLike;
  addEventListener: (type: string, listener: () => void) => unknown;
}

export interface BoardHandle {
  readonly finished: () => Promise<void>;
  readonly stop: () => void;
}

export const startBoard: (
  host: BoardHost,
  store: CommentStore,
) => SyncResult<BoardHandle, BoardError> = notImplemented;
