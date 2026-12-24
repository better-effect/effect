import type { HarnessPlugin } from '../contract.ts';
import { nameClashes } from '../program-names.ts';

export const PROCESS_NAME: Readonly<RegExp> = Object.freeze(/^[\w.-]+$/u);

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

export function clashCase(plugins: readonly HarnessPlugin[]): string | undefined {
  const [clash] = nameClashes(plugins);
  return clash === undefined
    ? undefined
    : `the name ${JSON.stringify(clash.name)} is listed by ${clash.harnesses.join(' and ')}`;
}
