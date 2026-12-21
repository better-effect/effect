export function firstLineOf(body: string): string {
  const end = body.search(/\r?\n/u);
  return (end < 0 ? body : body.slice(0, end)).trimEnd();
}

export function wordsOf(line: string): readonly string[] {
  return line.split(/\s+/u).filter((word) => word !== '');
}

export function fieldsOf(words: readonly string[]): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const word of words) {
    const at = word.indexOf('=');
    if (at > 0 && !fields.has(word.slice(0, at))) fields.set(word.slice(0, at), word.slice(at + 1));
  }
  return fields;
}

export function countOrNone(text: string | undefined): number | undefined {
  return text !== undefined && /^\d+$/u.test(text) ? Number(text) : undefined;
}

export function markerListOf(text: string): readonly string[] {
  return text === 'none' || text === '' ? [] : text.split(',');
}
