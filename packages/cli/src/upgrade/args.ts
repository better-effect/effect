import type { HarnessName } from '../polish.ts';
import { HARNESS_ORDER } from '../polish/launchers.ts';
import type { ImportStyle } from '../types.ts';
import type { AirlockTransientSemantics, ParsedUpgradeArgs, TimeoutSemantics } from '../upgrade.ts';

export const POLISH_HINT =
  'Use claude-code, codex, cursor or gemini, or --polish alone to detect one.';

const POLISH_FLAG = '--polish';
const POLISH_PREFIX = `${POLISH_FLAG}=`;

interface ArgState {
  only?: string;
  polishHarness?: 'auto' | HarnessName;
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

function isHarnessName(value: string): value is HarnessName {
  return HARNESS_ORDER.some((name) => name === value);
}

function isPolishArg(arg: string): boolean {
  return arg === POLISH_FLAG || arg.startsWith(POLISH_PREFIX);
}

function readPolish(state: ArgState, arg: string): string | undefined {
  if (arg === POLISH_FLAG) {
    state.polishHarness = 'auto';
    return undefined;
  }
  const value = arg.slice(POLISH_PREFIX.length);
  if (value === '') return `Option ${POLISH_PREFIX} needs a harness name. ${POLISH_HINT}`;
  if (value !== 'auto' && !isHarnessName(value)) {
    return `Bad value for --polish: ${value}. ${POLISH_HINT}`;
  }
  state.polishHarness = value;
  return undefined;
}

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
  if (isPolishArg(arg)) {
    const polish = readPolish(state, arg);
    return polish === undefined ? { takesValue: false } : { takesValue: false, error: polish };
  }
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
  for (let index = 0; index < args.length; index += 1) {
    const read = readFlag(state, args[index] ?? '', args[index + 1]);
    if (read.error !== undefined) return { ok: false, message: read.error };
    if (read.takesValue) index += 1;
  }
  const { only, ...rest } = state;
  return {
    ok: true,
    options: {
      ...(only === undefined ? {} : { only }),
      ...rest,
    },
  };
}
