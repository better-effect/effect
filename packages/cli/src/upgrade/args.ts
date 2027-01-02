import { REPORT_DIR } from '../report-model.ts';
import type { ImportStyle } from '../types.ts';
import type { AirlockTransientSemantics, ParsedUpgradeArgs, TimeoutSemantics } from '../upgrade.ts';

interface ArgState {
  only?: string;
  install: boolean;
  bench: boolean;
  reportDir?: string;
  timeout: TimeoutSemantics;
  airlockTransient: AirlockTransientSemantics;
  importStyle: ImportStyle;
  allowNodeMismatch: boolean;
  plan: boolean;
  json: boolean;
}

type ValueReader = (state: ArgState, value: string) => string | undefined;

const BOOLEAN_FLAGS: ReadonlyMap<string, (state: ArgState) => void> = new Map([
  [
    '--no-bench',
    (state) => {
      state.bench = false;
    },
  ],
  [
    '--plan',
    (state) => {
      state.plan = true;
    },
  ],
  [
    '--json',
    (state) => {
      state.json = true;
    },
  ],
]);

const UPGRADE_USAGE =
  'Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]';

const PLAN_JSON_MESSAGE = '--json requires --plan.';
const PLAN_REPORT_MESSAGE = '--plan cannot be used with --report-dir.';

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

function rejectPlan(state: ArgState): string | undefined {
  if (state.json && !state.plan) return PLAN_JSON_MESSAGE;
  if (state.plan && state.reportDir !== undefined) return PLAN_REPORT_MESSAGE;
  return undefined;
}

function optionsOf(state: ArgState): ParsedUpgradeArgs {
  const rejected = rejectPlan(state);
  if (rejected !== undefined) return { kind: 'invalid', message: rejected };
  const { only, reportDir, plan, json, ...rest } = state;
  const mode = json ? 'json' : 'text';
  return {
    kind: 'ok',
    options: {
      ...(only === undefined ? {} : { only }),
      ...rest,
      reportDir: reportDir ?? REPORT_DIR,
      ...(plan ? { plan: mode } : {}),
    },
  };
}

export function parseUpgradeArgs(args: readonly string[]): ParsedUpgradeArgs {
  const state: ArgState = {
    install: true,
    bench: true,
    timeout: 'wait-for-cleanup',
    airlockTransient: 'preserve',
    importStyle: 'packages',
    allowNodeMismatch: false,
    plan: false,
    json: false,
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
  return optionsOf(state);
}
