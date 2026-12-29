export type LiveState = 'running' | 'waiting' | 'settling';

export interface LiveHandle {
  readonly id: number;
  readonly name: string;
}

export interface LiveRecord extends LiveHandle {
  readonly parent: number | undefined;
  readonly parentName: string | undefined;
  readonly startedAt: number;
  readonly state: LiveState;
  readonly abortReason: unknown;
}

export interface LiveRegistry {
  readonly enter: (
    name: string,
    parent: LiveHandle | undefined,
    signal: AbortSignal,
  ) => LiveHandle | undefined;
  readonly waitStart: (live: LiveHandle | undefined) => void;
  readonly waitEnd: (live: LiveHandle | undefined) => void;
  readonly bodyEnded: (live: LiveHandle | undefined) => void;
  readonly leave: (live: LiveHandle | undefined) => void;
  readonly liveRecords: () => readonly LiveRecord[];
}

export const LIVE_PARENT: unique symbol = Symbol('better-effect.live-parent');
