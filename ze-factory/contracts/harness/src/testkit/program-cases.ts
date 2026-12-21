import { settleSync } from '@better-effect/kernel';
import type { HarnessPlugin } from '../contract.ts';
import { nameClashes } from '../program-names.ts';

export const PROCESS_NAME: Readonly<RegExp> = Object.freeze(/^[\w.-]+$/u);

export interface KitClear {
  readonly marker: string;
  readonly cleared: readonly string[];
  readonly leftover: readonly string[];
  readonly garbled: readonly string[];
}

export function programsCase(plugin: HarnessPlugin): string | undefined {
  const { binary } = plugin.install;
  if (binary.trim() === '') return 'the binary is blank';
  if (!PROCESS_NAME.test(binary)) {
    return `the binary ${JSON.stringify(binary)} is not a plain command name`;
  }
  const twice = plugin.usage.processNames.find(
    (name, index) => plugin.usage.processNames.indexOf(name) !== index,
  );
  return twice === undefined
    ? undefined
    : `the process name ${JSON.stringify(twice)} is listed twice in the usage entry`;
}

function judged(plugin: HarnessPlugin, clear: KitClear, screen: string): string {
  const settled = settleSync(() => plugin.clear.proof({ screen, marker: clear.marker }));
  return settled.kind === 'ok'
    ? settled.value
    : `threw: ${settled.defect instanceof Error ? settled.defect.message : String(settled.defect)}`;
}

function wrongScreen(
  plugin: HarnessPlugin,
  clear: KitClear,
  kind: 'cleared' | 'leftover' | 'garbled',
  wanted: 'cleared' | 'not-cleared' | 'unknown',
): string | undefined {
  for (const screen of clear[kind]) {
    const verdict = judged(plugin, clear, screen);
    if (verdict.startsWith('threw: ')) return `the clear proof ${verdict}`;
    if (verdict !== wanted) {
      return `the ${kind} screen ${JSON.stringify(screen)} is judged ${verdict}, not ${wanted}`;
    }
  }
  return undefined;
}

export function clearProofCase(plugin: HarnessPlugin, clear: KitClear): string | undefined {
  if (clear.cleared.length === 0 || clear.leftover.length === 0 || clear.garbled.length === 0) {
    return 'the clear fixture lacks a cleared, a leftover or a garbled screen';
  }
  return (
    wrongScreen(plugin, clear, 'cleared', 'cleared') ??
    wrongScreen(plugin, clear, 'leftover', 'not-cleared') ??
    wrongScreen(plugin, clear, 'garbled', 'unknown')
  );
}

export function clashCase(plugins: readonly HarnessPlugin[]): string | undefined {
  const [clash] = nameClashes(plugins);
  return clash === undefined
    ? undefined
    : `the name ${JSON.stringify(clash.name)} is listed by ${clash.harnesses.join(' and ')}`;
}
