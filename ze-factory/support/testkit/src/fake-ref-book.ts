export interface RefBook {
  readonly create: (ref: string) => 'created' | 'exists';
  readonly remove: (ref: string) => 'deleted' | 'gone';
  readonly claims: () => readonly string[];
  readonly questions: () => readonly string[];
  readonly given: () => readonly string[];
}

const HEADS = 'refs/heads/';
const CLAIMS = `${HEADS}claim/`;
const QUESTIONS = `${HEADS}question/`;

export function fullRef(ref: string): string {
  return ref.startsWith('refs/') ? ref : `${HEADS}${ref}`;
}

export function refBook(seed: readonly string[]): RefBook {
  const held = new Map<string, string>();
  for (const ref of seed) held.set(fullRef(ref), ref);
  return {
    create: (ref) => {
      const full = fullRef(ref);
      if (held.has(full)) return 'exists';
      held.set(full, ref);
      return 'created';
    },
    remove: (ref) => (held.delete(fullRef(ref)) ? 'deleted' : 'gone'),
    claims: () => [...held.keys()].filter((full) => full.startsWith(CLAIMS)),
    questions: () => [...held.keys()].filter((full) => full.startsWith(QUESTIONS)),
    given: () => [...held.values()],
  };
}
