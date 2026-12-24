import type { HarnessID } from '@better-effect/zf-model';
import type { HarnessPlugin } from './contract.ts';

export interface NameClash {
  readonly name: string;
  readonly harnesses: readonly HarnessID[];
}

export function programNamesOf(plugin: HarnessPlugin): readonly string[] {
  return [...new Set([plugin.install.binary, ...plugin.usage.processNames])];
}

export function harnessOfProgram(
  plugins: readonly HarnessPlugin[],
  program: string,
): HarnessID | undefined {
  return plugins.find((plugin) => programNamesOf(plugin).includes(program))?.id;
}

export function nameClashes(plugins: readonly HarnessPlugin[]): readonly NameClash[] {
  const owners = new Map<string, HarnessID[]>();
  for (const plugin of plugins) {
    for (const name of programNamesOf(plugin)) {
      owners.set(name, [...(owners.get(name) ?? []), plugin.id]);
    }
  }
  return [...owners.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([name, harnesses]) => ({ name, harnesses }));
}
