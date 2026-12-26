import type { Log } from '@better-effect/zf-ports';

export interface AppOffPorts {
  readonly show: (stream: 'err', lines: readonly string[]) => void;
  readonly log: Pick<Log, 'event'>;
}

export function noteAppOff(why: string | undefined, { show, log }: AppOffPorts): void {
  if (why === undefined) return;
  show('err', [`WARN ${why}`]);
  log.event({ event: 'github-app-off', detail: { why } });
}
