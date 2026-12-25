import { err, ok, settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { SetupError, SetupReport, withoutJsoncExtras } from '../otel/index.ts';
import type { Answer, Env, FileState, OtelSetup, Settings, SetupSystem } from '../otel/index.ts';

export interface MemorySystem {
  readonly system: SetupSystem;
  readonly files: Map<string, string>;
}

function missing(file: string): SetupError {
  return new SetupError({ message: `${file}: no such file`, code: 1 });
}

function parsed(file: string, text: string | undefined): Answer<Settings> {
  if (text === undefined || text.trim() === '') return ok({});
  const result = settleSync((): unknown => JSON.parse(withoutJsoncExtras(text)));
  if (result.kind !== 'ok')
    return err(new SetupError({ message: `${file}: the text is not JSON`, code: 1 }));
  return isRecord(result.value)
    ? ok(result.value)
    : err(new SetupError({ message: `${file} is not a JSON object`, code: 1 }));
}

export function memorySystem(
  seed: Readonly<Record<string, string>>,
  executable: (target: string) => boolean = () => false,
): MemorySystem {
  const files = new Map<string, string>(Object.entries(seed));
  const stateOf = (target: string): FileState => {
    if (files.has(target)) return 'file';
    const prefix = `${target}/`;
    return [...files.keys()].some((key) => key.startsWith(prefix)) ? 'folder' : 'missing';
  };
  const system: SetupSystem = {
    fileState: (target) => ok(stateOf(target)),
    executableState: (target) => ok(executable(target)),
    readText: (file) => {
      const text = files.get(file);
      return text === undefined ? err(missing(file)) : ok(text);
    },
    realPath: (target) => (stateOf(target) === 'missing' ? err(missing(target)) : ok(target)),
    writeText: (file, content) => {
      files.set(file, content);
      return ok(undefined);
    },
    removePath: (target) => {
      for (const key of files.keys())
        if (key === target || key.startsWith(`${target}/`)) files.delete(key);
      return ok(undefined);
    },
    parseSettings: parsed,
  };
  return { system, files };
}

export interface MemorySetup {
  readonly setup: OtelSetup;
  readonly files: Map<string, string>;
  readonly lines: string[];
}

export const MEMORY_HOME = '/home/kit';
export const MEMORY_BIN = '/kit/bin';

export function memorySetup(
  seed: Readonly<Record<string, string>>,
  options: {
    readonly executable?: (target: string) => boolean;
    readonly env?: Env;
    readonly now?: number;
  } = {},
): MemorySetup {
  const memory = memorySystem(seed, options.executable);
  const lines: string[] = [];
  const setup: OtelSetup = {
    paths: {
      home: MEMORY_HOME,
      base: `${MEMORY_HOME}/.better-effect/otel`,
      backups: `${MEMORY_HOME}/.better-effect/otel/backups`,
      prior: `${MEMORY_HOME}/.better-effect/otel/prior.json`,
      searchPath: MEMORY_BIN,
    },
    env: options.env ?? {},
    report: new SetupReport((line) => {
      lines.push(line);
    }),
    now: options.now ?? Date.parse('2026-12-20T10:00:00Z'),
    system: memory.system,
  };
  return { setup, files: memory.files, lines };
}
