export interface LedgerRefs {
  readonly issues: ReadonlyMap<string, number>;
  readonly urls: ReadonlyMap<number, string>;
}

function placeholderValue(kind: string, name: string, ids: LedgerRefs): string | undefined {
  if (kind === 'url') return ids.urls.get(Number(name));
  const number = ids.issues.get(name);
  return number === undefined ? undefined : `#${String(number)}`;
}

export function resolvePlaceholders(
  text: string,
  ids: LedgerRefs,
): { readonly text: string } | { readonly unresolved: readonly string[] } {
  const unresolved: string[] = [];
  const replaced = text.replaceAll(
    /\{\{(issue|url):([a-z0-9-]+)\}\}/gu,
    (whole, kind: string, name: string) => {
      const value = placeholderValue(kind, name, ids);
      if (value === undefined) unresolved.push(whole);
      return value ?? whole;
    },
  );
  return unresolved.length === 0 ? { text: replaced } : { unresolved };
}
