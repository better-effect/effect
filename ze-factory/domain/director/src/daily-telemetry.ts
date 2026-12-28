import type { Log } from '@better-effect/zf-ports';

export interface OldTelemetry {
  readonly folder: string;
  readonly files: number;
  readonly bytes: number;
  readonly oldest: string;
  readonly names: readonly string[];
  readonly removed: number;
  readonly unremoved: number;
  readonly unread: number;
}
export interface UnreadTelemetry {
  readonly folder: string;
  readonly problem: string;
}

const MB = 1_048_576;

function removalOf({ removed, unremoved }: OldTelemetry): readonly string[] {
  if (removed === 0 && unremoved === 0) {
    return [
      'No file was removed. Remove them by hand. The key otel.removeFilesAfterDays in the config file gives the age at which the runner removes such a file.',
    ];
  }
  return [
    ...(removed > 0 ? [`The runner removed ${String(removed)} of them.`] : []),
    ...(unremoved > 0 ? [`The runner could not remove ${String(unremoved)} of them.`] : []),
  ];
}

function sayLine(old: OldTelemetry): string {
  const { folder, files, bytes, oldest } = old;
  const found = `contribute: ${String(files)} old telemetry files (${String(Math.round(bytes / MB))} MB, the oldest of ${oldest}) are in ${folder}.`;
  return [found, ...removalOf(old)].join(' ');
}

export function logTelemetryFiles(
  log: Log,
  found: OldTelemetry | UnreadTelemetry | undefined,
): void {
  if (found === undefined) return;
  if ('problem' in found) {
    log.event({ event: 'telemetry-files-unread', detail: { ...found } });
    return;
  }
  log.event({ event: 'telemetry-files-old', detail: { ...found } });
  log.say(sayLine(found));
}
