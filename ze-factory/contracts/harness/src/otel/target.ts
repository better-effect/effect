import type { Op, SyncResult } from '@better-effect/kernel';
import type { SetupError } from './errors.ts';

export const PRIVATE_FILE = 0o600;

export type Env = Readonly<Record<string, string | undefined>>;
export type Answer<A> = SyncResult<A, SetupError>;
export type FileState = 'file' | 'folder' | 'other' | 'missing';
export type Settings = Record<string, unknown>;

export interface SetupSystem {
  readonly fileState: (target: string) => Answer<FileState>;
  readonly executableState: (target: string) => Answer<boolean>;
  readonly readText: (file: string) => Answer<string>;
  readonly realPath: (target: string) => Answer<string>;
  readonly writeText: (file: string, content: string, mode?: number) => Answer<void>;
  readonly removePath: (target: string) => Answer<void>;
  readonly parseSettings: (file: string, text: string | undefined) => Answer<Settings>;
}

export interface OtelPaths {
  readonly home: string;
  readonly base: string;
  readonly backups: string;
  readonly prior: string;
  readonly searchPath: string;
}

export class SetupReport {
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

export interface OtelSetup {
  readonly paths: OtelPaths;
  readonly env: Env;
  readonly report: SetupReport;
  readonly now: number;
  readonly system: SetupSystem;
}

export interface OtelTarget {
  readonly id: string;
  readonly displayName: string;
  readonly detect: (setup: OtelSetup) => Op<boolean>;
  readonly check: (setup: OtelSetup) => Op<void, SetupError>;
  readonly enable: (setup: OtelSetup) => Op<void, SetupError>;
  readonly disable: (setup: OtelSetup) => Op<void, SetupError>;
}
