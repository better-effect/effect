import path from 'node:path';
import { DEFAULT_MIN_SPAN_NANOS, LABEL, SYSTEMD_UNIT } from './setup-texts.ts';
import type { Platform } from './setup-probes.ts';

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const PRIVATE_FILE = 0o600;
export const PRIVATE_FOLDER = 0o700;

export type Mode = 'install' | 'check' | 'uninstall' | 'help';
export type Env = Readonly<Record<string, string | undefined>>;

export interface Paths {
  readonly home: string;
  readonly base: string;
  readonly binDir: string;
  readonly bin: string;
  readonly conf: string;
  readonly backups: string;
  readonly prior: string;
  readonly priorCodex: string;
  readonly claude: string;
  readonly codex: string;
  readonly grokDir: string;
  readonly grok: string;
  readonly opencodeDir: string;
  readonly t3: string;
  readonly plist: string;
  readonly unit: string;
  readonly minSpanNanos: string;
  readonly searchPath: string;
}

export class Report {
  changed = false;
  failed = false;
  readonly #print: (line: string) => void;

  constructor(print: (line: string) => void) {
    this.#print = print;
  }

  say(line: string): void {
    this.#print(line);
  }

  change(what: string): void {
    this.changed = true;
    this.say(`changed: ${what}`);
  }

  pass(what: string): void {
    this.say(`OK   ${what}`);
  }

  fail(what: string): void {
    this.failed = true;
    this.say(`FAIL ${what}`);
  }

  skip(what: string): void {
    this.say(`SKIP ${what}`);
  }
}

export interface Setup {
  readonly paths: Paths;
  readonly platform: Platform;
  readonly report: Report;
  readonly now: number;
}

export function modeOf(args: readonly string[]): Mode | undefined {
  const [first = ''] = args;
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
    priorCodex: path.join(base, 'prior-codex-otel.toml'),
    claude: path.join(home, '.claude', 'settings.json'),
    codex: path.join(env['CODEX_HOME'] ?? path.join(home, '.codex'), 'config.toml'),
    grokDir: path.join(home, '.grok'),
    grok: path.join(home, '.grok', 'config.toml'),
    opencodeDir: path.join(home, '.config', 'opencode'),
    t3: env['T3_SETTINGS'] ?? path.join(home, '.t3', 'userdata', 'settings.json'),
    plist: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    unit: path.join(home, '.config', 'systemd', 'user', SYSTEMD_UNIT),
    minSpanNanos: env['BE_OTEL_MIN_SPAN_NANOS'] ?? DEFAULT_MIN_SPAN_NANOS,
    searchPath: env['PATH'] ?? '',
  };
}
