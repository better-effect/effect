export interface TakenOption {
  readonly value: string | undefined;
  readonly rest: readonly string[];
}

export function takeOption(args: readonly string[], name: string): TakenOption {
  const at = args.indexOf(name);
  if (at < 0) return { value: undefined, rest: args };
  return { value: args[at + 1], rest: args.filter((_, index) => index !== at && index !== at + 1) };
}

export interface TakenFlags {
  readonly values: ReadonlyMap<string, string>;
  readonly rest: readonly string[];
}

export function takeFlags(
  args: readonly string[],
  flags: readonly string[],
): TakenFlags | undefined {
  const values = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (!flags.includes(arg)) {
      rest.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value === '' || values.has(arg)) return undefined;
    values.set(arg, value);
    index += 1;
  }
  return { values, rest };
}
