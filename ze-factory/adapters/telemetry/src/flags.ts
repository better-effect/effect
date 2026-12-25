import { parseArgs } from 'node:util';
import { settleSync } from '@better-effect/kernel';

export type FlagKinds = Readonly<Record<string, 'string' | 'boolean'>>;
export type FlagValues = Readonly<Record<string, string | boolean | undefined>>;

export function parseFlags(args: readonly string[], kinds: FlagKinds): FlagValues | undefined {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      options: Object.fromEntries(Object.entries(kinds).map(([name, type]) => [name, { type }])),
      strict: true,
      allowPositionals: false,
    }),
  );
  return parsed.kind === 'ok' ? parsed.value.values : undefined;
}

export function textFlag(values: FlagValues, name: string): string | undefined {
  const value = values[name];
  return typeof value === 'string' ? value : undefined;
}
