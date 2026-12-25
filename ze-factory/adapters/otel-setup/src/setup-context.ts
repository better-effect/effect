import path from 'node:path';
import { SetupReport } from '@better-effect/zf-harness-contract/otel';
import type { Env, OtelPaths, OtelSetup } from '@better-effect/zf-harness-contract/otel';
import type { Platform } from './setup-probes.ts';
import { DEFAULT_MIN_SPAN_NANOS, LABEL, SYSTEMD_UNIT } from './setup-texts.ts';

export { SetupReport as Report };
export type { Env };

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const PRIVATE_FOLDER = 0o700;
export const SKIP_WORD = '--skip=';

export type Mode = 'install' | 'check' | 'uninstall' | 'help';

export interface Paths extends OtelPaths {
  readonly binDir: string;
  readonly bin: string;
  readonly conf: string;
  readonly plist: string;
  readonly unit: string;
  readonly minSpanNanos: string;
}

export interface Setup extends OtelSetup {
  readonly paths: Paths;
  readonly platform: Platform;
}

export function skipsOf(args: readonly string[]): readonly string[] {
  return args.filter((arg) => arg.startsWith(SKIP_WORD)).map((arg) => arg.slice(SKIP_WORD.length));
}

export function modeWords(args: readonly string[]): readonly string[] {
  return args.filter((arg) => !arg.startsWith(SKIP_WORD));
}

export function modeOf(args: readonly string[]): Mode | undefined {
  const [first = ''] = modeWords(args);
  if (first === '') return 'install';
  if (first === '--check') return 'check';
  if (first === '--uninstall') return 'uninstall';
  return first === '-h' || first === '--help' ? 'help' : undefined;
}

export function pathsOf(env: Env): Paths {
  const home = env['HOME'] ?? '';
  const base = env['BE_OTEL_HOME'] ?? path.join(home, '.better-effect', 'otel');
  const binDir = path.join(base, 'bin');
  return {
    home,
    base,
    binDir,
    bin: path.join(binDir, 'otelcol-contrib'),
    conf: path.join(base, 'config.yaml'),
    backups: path.join(base, 'backups'),
    prior: path.join(base, 'prior.json'),
    plist: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    unit: path.join(home, '.config', 'systemd', 'user', SYSTEMD_UNIT),
    minSpanNanos: env['BE_OTEL_MIN_SPAN_NANOS'] ?? DEFAULT_MIN_SPAN_NANOS,
    searchPath: env['PATH'] ?? '',
  };
}
