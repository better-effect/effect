import { isBoolean, isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { done, failed } from './types.ts';
import type { Outcome } from './types.ts';

export interface BridgeOptions {
  readonly pollSeconds: number;
  readonly failureBaseSeconds: number;
  readonly failureMaxSeconds: number;
  readonly statusSeconds: number;
  readonly runnersSeconds: number;
  readonly deskCheckSeconds: number;
  readonly wakeOnReply: boolean;
  readonly parallelFeeds: boolean;
  readonly conditionalReads: boolean;
  readonly asyncToolHook: boolean;
}

export const OPTIONS_KEY = 'chatBridge';

export const DEFAULT_OPTIONS: BridgeOptions = Object.freeze({
  pollSeconds: 3,
  failureBaseSeconds: 3,
  failureMaxSeconds: 60,
  statusSeconds: 30,
  runnersSeconds: 10,
  deskCheckSeconds: 60,
  wakeOnReply: true,
  parallelFeeds: true,
  conditionalReads: true,
  asyncToolHook: true,
});

type NumberKey = {
  [Key in keyof BridgeOptions]: BridgeOptions[Key] extends number ? Key : never;
}[keyof BridgeOptions];
type FlagKey = Exclude<keyof BridgeOptions, NumberKey>;

export function optionsOf(root: unknown): Outcome<BridgeOptions> {
  const given = propertyOf(root, OPTIONS_KEY, (value): value is unknown => value !== undefined);
  if (given === undefined) return done(DEFAULT_OPTIONS);
  if (!isRecord(given)) return failed(`the config file has no valid ${OPTIONS_KEY}`);
  const wrong: string[] = [];
  const whole = (key: NumberKey, least: number): number => {
    const value = given[key] ?? DEFAULT_OPTIONS[key];
    if (isNumber(value) && Number.isInteger(value) && value >= least) return value;
    wrong.push(`${OPTIONS_KEY}.${key}`);
    return DEFAULT_OPTIONS[key];
  };
  const flag = (key: FlagKey): boolean => {
    const value = given[key] ?? DEFAULT_OPTIONS[key];
    if (isBoolean(value)) return value;
    wrong.push(`${OPTIONS_KEY}.${key}`);
    return DEFAULT_OPTIONS[key];
  };
  const options: BridgeOptions = {
    pollSeconds: whole('pollSeconds', 1),
    failureBaseSeconds: whole('failureBaseSeconds', 1),
    failureMaxSeconds: whole('failureMaxSeconds', 1),
    statusSeconds: whole('statusSeconds', 1),
    runnersSeconds: whole('runnersSeconds', 1),
    deskCheckSeconds: whole('deskCheckSeconds', 0),
    wakeOnReply: flag('wakeOnReply'),
    parallelFeeds: flag('parallelFeeds'),
    conditionalReads: flag('conditionalReads'),
    asyncToolHook: flag('asyncToolHook'),
  };
  for (const key of Object.keys(given)) {
    if (!Object.hasOwn(DEFAULT_OPTIONS, key)) wrong.push(`${OPTIONS_KEY}.${key} (an unknown key)`);
  }
  return wrong.length === 0
    ? done(options)
    : failed(`the config file has no valid ${wrong.join(', ')}`);
}
