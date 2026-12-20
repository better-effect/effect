import { err, ok, settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { SetupError, withoutJsoncExtras } from '../otel/index.ts';
import type { Answer, FileState, Settings, SetupSystem } from '../otel/index.ts';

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
