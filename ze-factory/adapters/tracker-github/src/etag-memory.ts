export interface Kept {
  readonly etag: string;
  readonly body: string;
}

export interface EtagMemory {
  readonly get: (key: string) => Kept | undefined;
  readonly keep: (key: string, kept: Kept) => void;
  readonly forget: (key: string) => void;
  readonly dropItem: (item: number) => number;
  readonly size: () => number;
  readonly entries: () => readonly (readonly [string, Kept])[];
}

const ITEM_PARTS: readonly string[] = Object.freeze(['/issues/', '/pulls/']);
const DIGIT: Readonly<RegExp> = Object.freeze(/\d/u);

function mentionedAt(key: string, part: string): boolean {
  let at = key.indexOf(part);
  while (at !== -1) {
    const end = at + part.length;
    if (!DIGIT.test(key.charAt(end))) return true;
    at = key.indexOf(part, at + 1);
  }
  return false;
}

export function mentions(key: string, item: number): boolean {
  return ITEM_PARTS.some((part) => mentionedAt(key, `${part}${String(item)}`));
}

export function etagMemory(
  entries: number,
  seed: readonly (readonly [string, Kept])[] = [],
): EtagMemory {
  const kept = new Map<string, Kept>(entries < 1 ? [] : seed.slice(-entries));
  return {
    get: (key) => {
      const found = kept.get(key);
      if (found === undefined) return undefined;
      kept.delete(key);
      kept.set(key, found);
      return found;
    },
    keep: (key, value) => {
      if (entries < 1) return;
      kept.delete(key);
      kept.set(key, value);
      for (const oldest of kept.keys()) {
        if (kept.size <= entries) break;
        kept.delete(oldest);
      }
    },
    forget: (key) => {
      kept.delete(key);
    },
    dropItem: (item) => {
      const gone = [...kept.keys()].filter((key) => mentions(key, item));
      for (const key of gone) kept.delete(key);
      return gone.length;
    },
    size: () => kept.size,
    entries: () => [...kept.entries()],
  };
}
