import type { SyncResult } from '@better-effect/kernel';

export interface FileWatchInput {
  readonly dir: string;
  readonly name: string;
  readonly onChange: () => void;
}
export interface FileWatch {
  readonly close: () => void;
}
export type WatchFile = (input: FileWatchInput) => SyncResult<FileWatch, never>;
