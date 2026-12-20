import type { HarnessID } from '../model.ts';
import { claudeHarness } from './claude.ts';
import { codexHarness } from './codex.ts';
import type { HarnessFactory, HarnessHost, HarnessPlugin } from './contract.ts';
import { grokHarness } from './grok.ts';
import { opencodeHarness } from './opencode.ts';

export const HARNESSES: readonly HarnessFactory[] = Object.freeze([
  claudeHarness,
  codexHarness,
  opencodeHarness,
  grokHarness,
]);

export function harnessRegistry(
  host: HarnessHost,
  factories: readonly HarnessFactory[] = HARNESSES,
): readonly HarnessPlugin[] {
  return factories.map((factory) => factory(host));
}

export function harnessOf(
  registry: readonly HarnessPlugin[],
  id: HarnessID,
): HarnessPlugin | undefined {
  return registry.find((plugin) => plugin.id === id);
}

export function registeredIDs(registry: readonly HarnessPlugin[]): readonly HarnessID[] {
  return registry.map((plugin) => plugin.id);
}
