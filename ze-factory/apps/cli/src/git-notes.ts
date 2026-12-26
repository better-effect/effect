import type { ListNote } from '@better-effect/zf-git';
import type { Log } from '@better-effect/zf-ports';

type EventLog = Pick<Log, 'event'>;

export interface GitNotes {
  readonly note: (note: ListNote) => void;
  readonly use: (log: EventLog) => void;
}

export function gitNotes(start: () => EventLog): GitNotes {
  let current: EventLog | undefined;
  return {
    note: ({ event, ...detail }) => {
      (current ?? start()).event({ event, detail });
    },
    use: (log) => {
      current = log;
    },
  };
}
