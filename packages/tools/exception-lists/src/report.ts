import type { DetectedList, KnownList } from './model.ts';

const UNIT_SEPARATOR = '\u001F';

function keyOf(list: {
  readonly file: string;
  readonly name: string;
  readonly rule?: string;
}): string {
  return [list.file, list.name, list.rule ?? ''].join(UNIT_SEPARATOR);
}

function describe(list: { readonly name: string; readonly rule?: string }): string {
  return list.rule === undefined ? list.name : `${list.name} (rule ${list.rule})`;
}

export function unknownLists(
  detected: readonly DetectedList[],
  known: readonly KnownList[],
): readonly DetectedList[] {
  const knownKeys = new Set(known.map(keyOf));
  const seen = new Set<string>();
  return detected.filter((list) => {
    const key = keyOf(list);
    if (knownKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function staleLists(
  detected: readonly DetectedList[],
  known: readonly KnownList[],
): readonly KnownList[] {
  const detectedKeys = new Set(detected.map(keyOf));
  return known.filter((list) => !detectedKeys.has(keyOf(list)));
}

export function formatUnknown(list: DetectedList): string {
  return `${list.file}: ${describe(list)} is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner`;
}

export function formatStale(list: KnownList): string {
  return `${list.file}: ${describe(list)} is on KNOWN_LISTS but the list no longer exists (removed by ${list.removedBy}): remove it from KNOWN_LISTS in packages/tools/exception-lists/src/known-lists.ts`;
}
