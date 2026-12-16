import type { GateConfig } from './model.ts';

const SINGLE_FLAGS: readonly string[] = Object.freeze([
  '--known-lists',
  '--known-scripts',
  '--scripts',
  '--setting-factory',
]);
const SKIP_FLAG = '--skip';

export const USAGE =
  'usage: exception-lists --known-lists <file> --known-scripts <file> --scripts <folder> --setting-factory <file> [--skip <folder name>]...';

function pairsOf(args: readonly string[]): readonly (readonly [string, string])[] | undefined {
  const pairs: (readonly [string, string])[] = [];
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index] ?? '';
    const value = args[index + 1];
    if (value === undefined || value === '') return undefined;
    if (!SINGLE_FLAGS.includes(flag) && flag !== SKIP_FLAG) return undefined;
    pairs.push([flag, value]);
  }
  return pairs;
}

export function configOf(args: readonly string[]): GateConfig | undefined {
  const pairs = pairsOf(args);
  if (pairs === undefined) return undefined;
  const single = new Map(pairs.filter(([flag]) => flag !== SKIP_FLAG));
  const knownLists = single.get('--known-lists');
  const knownScripts = single.get('--known-scripts');
  const scripts = single.get('--scripts');
  const settingFactory = single.get('--setting-factory');
  if (knownLists === undefined || knownScripts === undefined) return undefined;
  if (scripts === undefined || settingFactory === undefined) return undefined;
  const skipped = pairs.filter(([flag]) => flag === SKIP_FLAG).map(([, value]) => value);
  return { knownLists, knownScripts, scripts, settingFactory, skipped };
}
