import type { ImportStyle } from '../types.ts';
import type { AirlockTransientSemantics, ParsedUpgradeArgs, TimeoutSemantics } from '../upgrade.ts';

/** The options while the arguments are read; each flag handler writes its field. */
interface ArgState {
  only?: string;
  depsFrom?: string;
  install: boolean;
  bench: boolean;
  gate: boolean;
  reportDir: string;
  timeout: TimeoutSemantics;
  airlockTransient: AirlockTransientSemantics;
  importStyle: ImportStyle;
  allowNodeMismatch: boolean;
}

/** Reads a flag's value into the state; resolves with a usage error message, or undefined when the value is fine. */
type ValueReader = (state: ArgState, value: string) => string | undefined;

const BOOLEAN_FLAGS: ReadonlyMap<string, (state: ArgState) => void> = new Map([
  [
    '--no-install',
    (state) => {
      state.install = false;
    },
  ],
  [
    '--no-bench',
    (state) => {
      state.bench = false;
    },
  ],
  [
    '--gate',
    (state) => {
      state.gate = true;
    },
  ],
  [
    '--allow-node-mismatch',
    (state) => {
      state.allowNodeMismatch = true;
    },
  ],
]);

const SEMANTICS_VALUES: ReadonlyMap<string, (state: ArgState) => void> = new Map([
  [
    'airlockTransient=preserve',
    (state) => {
      state.airlockTransient = 'preserve';
    },
  ],
  [
    'airlockTransient=enable',
    (state) => {
      state.airlockTransient = 'enable';
    },
  ],
  [
    'timeout=wait-for-cleanup',
    (state) => {
      state.timeout = 'wait-for-cleanup';
    },
  ],
  [
    'timeout=deadline',
    (state) => {
      state.timeout = 'deadline';
    },
  ],
]);

const readSemantics: ValueReader = (state, value) => {
  const set = SEMANTICS_VALUES.get(value);
  if (set === undefined) {
    return `Bad value for --semantics: ${value}. Use timeout=wait-for-cleanup or timeout=deadline, and airlockTransient=preserve or airlockTransient=enable.`;
  }
  set(state);
  return undefined;
};

const readImportStyle: ValueReader = (state, value) => {
  if (value !== 'packages' && value !== 'kit') {
    return `Bad value for --import-style: ${value}. Use packages or kit.`;
  }
  state.importStyle = value;
  return undefined;
};

const VALUE_FLAGS: ReadonlyMap<string, ValueReader> = new Map<string, ValueReader>([
  [
    '--only',
    (state, value) => {
      state.only = value;
      return undefined;
    },
  ],
  [
    '--deps-from',
    (state, value) => {
      state.depsFrom = value;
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
  ['--semantics', readSemantics],
  ['--import-style', readImportStyle],
]);

/** Reads one flag (with the argument after it, which a value flag takes): the usage error if any, and whether the next argument was used. */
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
      error: `Unknown option: ${arg}. Run better-effect --help for the options of upgrade.`,
    };
  }
  if (next === undefined || next.startsWith('--')) {
    return { takesValue: true, error: `Option ${arg} needs a value.` };
  }
  const error = readValue(state, next);
  return error === undefined ? { takesValue: true } : { takesValue: true, error };
}

/** Reads `--only`, `--deps-from`, `--no-install`, `--no-bench`, `--gate`, `--report-dir`, `--semantics`, `--import-style`, `--allow-node-mismatch`; an unknown flag, a missing value or a bad enum is a usage error. */
export function parseUpgradeArgs(args: readonly string[]): ParsedUpgradeArgs {
  const state: ArgState = {
    install: true,
    bench: true,
    gate: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    airlockTransient: 'preserve',
    importStyle: 'packages',
    allowNodeMismatch: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const read = readFlag(state, args[index] ?? '', args[index + 1]);
    if (read.error !== undefined) return { ok: false, message: read.error };
    if (read.takesValue) index += 1;
  }
  const { only, depsFrom, ...rest } = state;
  return {
    ok: true,
    options: {
      ...(only === undefined ? {} : { only }),
      ...(depsFrom === undefined ? {} : { depsFrom }),
      ...rest,
    },
  };
}
