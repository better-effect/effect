export function targetsOf(first: string, source: number): number[] {
  if (!first.startsWith('Follow-up filed:')) return [];
  const targets = new Set<number>();
  let rest = first.slice('Follow-up filed:'.length).trimStart();
  let additional = false;
  while (rest.length > 0) {
    const hit = /^#([1-9]\d*)\b/u.exec(rest);
    if (!hit) break;
    const target = Number(hit[1]);
    rest = rest.slice(hit[0].length);
    const next = /^(?:\s*\([^()]*\))?(?:,\s*(?:and\s+)?|\s+and\s+|\s+)(?=#)/u.exec(rest);
    if (
      additional &&
      !next &&
      !/^(?:\s*\([^()]*\))?(?:\s*$|\.(?:\s|$)|,\s+both\s+for\b)/u.test(rest)
    )
      break;
    if (Number.isSafeInteger(target) && target !== source) targets.add(target);
    if (!next) break;
    additional = true;
    rest = rest.slice(next[0].length);
  }
  return [...targets];
}
