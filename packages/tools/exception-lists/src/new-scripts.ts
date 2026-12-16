import { KNOWN_SCRIPTS_FILE } from './model.ts';

export function newScripts(
  present: readonly string[],
  known: readonly string[],
): readonly string[] {
  const knownFiles = new Set(known);
  return present.filter((file) => !knownFiles.has(file));
}

export function goneScripts(
  present: readonly string[],
  known: readonly string[],
): readonly string[] {
  const presentFiles = new Set(present);
  return known.filter((file) => !presentFiles.has(file));
}

export function formatNewScript(file: string): string {
  return `${file}: new scripts go to packages/tools/<name>, not tools/scripts`;
}

export function formatGoneScript(file: string): string {
  return `${file}: is on the list of known scripts but the file is gone: remove it from ${KNOWN_SCRIPTS_FILE}`;
}
