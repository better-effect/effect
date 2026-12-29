import { GATE_ATTRIBUTE, GENERATOR_ATTRIBUTE } from './generated-paths-attributes.ts';
import type { GeneratedPathsSettings } from './settings.ts';

export const IGNORE_KEY = 'ignorePatterns';

export function blockFindings(
  settings: GeneratedPathsSettings,
  expected: readonly string[],
  list: readonly string[],
): readonly string[] {
  const missing = expected.filter((entry) => !list.includes(entry));
  if (missing.length > 0) {
    return [
      `${settings.formatterConfig}: ${IGNORE_KEY} lacks generated patterns; add ${missing.join(', ')} (run ${settings.writeCommand})`,
    ];
  }
  const fresh = expected.every((entry, index) => list[index] === entry);
  return fresh
    ? list
        .slice(expected.length)
        .filter((entry) => expected.includes(entry))
        .map(
          (entry) =>
            `${settings.formatterConfig}: ${entry} is a generated pattern written a second time, a second list; remove it from the hand-written entries`,
        )
    : [
        `${settings.formatterConfig}: the generated patterns must come first in ${settings.attributesFile} order; reorder ${IGNORE_KEY} (run ${settings.writeCommand})`,
      ];
}

export function unbackedFindings(
  settings: GeneratedPathsSettings,
  file: string,
  entries: readonly string[],
  known: ReadonlySet<string>,
): readonly string[] {
  return entries
    .filter((entry) => entry.includes('generated') && !known.has(entry))
    .map(
      (entry) =>
        `${file}: ${entry} looks like a generated path that ${settings.attributesFile} does not list; add a line with ${GENERATOR_ATTRIBUTE} and ${GATE_ATTRIBUTE}`,
    );
}
