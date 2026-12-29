import type { ImportStyle } from '../types.ts';
import type { AirlockTransientSemantics, ParsedUpgradeArgs, TimeoutSemantics } from '../upgrade.ts';

interface ArgState {
  only?: string;
  install: boolean;
  bench: boolean;
  reportDir: string;
  timeout: TimeoutSemantics;
  airlockTransient: AirlockTransientSemantics;
  importStyle: ImportStyle;
  allowNodeMismatch: boolean;
}

type ValueReader = (state: ArgState, value: string) => string | undefined;

const BOOLEAN_FLAGS: ReadonlyMap<string, (state: ArgState) => void> = new Map([
  [
    '--no-bench',
    (state) => {
      state.bench = false;
    },
  ],
]);

const UPGRADE_USAGE =
  'Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]';

const VALUE_FLAGS: ReadonlyMap<string, ValueReader> = new Map<string, ValueReader>([
  [
    '--only',
    (state, value) => {
      state.only = value;
      return undefined;
    },
  ],
  [
    '--report-dir',
    (state, value) => {
      state.reportDir = value;
      return undefined;
    },
  ],
]);

function readFlag(
  state: ArgState,
  arg: string,
  next: string | undefined,
): { readonly error?: string; readonly takesValue: boolean } {
  const setFlag = BOOLEAN_FLAGS.get(arg);
  if (setFlag !== undefined) {
    setFlag(state);
    return { takesValue: false };
  }
  const readValue = VALUE_FLAGS.get(arg);
  if (readValue === undefined) {
    return {
      takesValue: false,
      error: `Unknown option: ${arg}. ${UPGRADE_USAGE}`,
    };
  }
  if (next === undefined || next.startsWith('--')) {
    return { takesValue: true, error: `Option ${arg} needs a value.` };
  }
  const error = readValue(state, next);
  return error === undefined ? { takesValue: true } : { takesValue: true, error };
}

export function parseUpgradeArgs(args: readonly string[]): ParsedUpgradeArgs {
  const state: ArgState = {
    install: true,
    bench: true,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    airlockTransient: 'preserve',
    importStyle: 'packages',
    allowNodeMismatch: false,
  };
  const { length } = args;
  const given = new Map<number, string | undefined>();
  const argAt = (index: number): string | undefined => {
    if (!given.has(index)) given.set(index, args[index]);
    return given.get(index);
  };
  for (let index = 0; index < length; index += 1) {
    const read = readFlag(state, argAt(index) ?? '', argAt(index + 1));
    if (read.error !== undefined) return { kind: 'invalid', message: read.error };
    if (read.takesValue) index += 1;
  }
  const { only, ...rest } = state;
  return {
    kind: 'ok',
    options: {
      ...(only === undefined ? {} : { only }),
      ...rest,
    },
  };
}
