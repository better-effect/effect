import { settleSync } from '@better-effect/kernel';

export function pathMatcherOf(patterns: readonly string[]): (file: string) => boolean {
  const made = patterns.flatMap((source) => {
    const pattern = settleSync(() => new RegExp(source, 'u'));
    return pattern.kind === 'ok' ? [pattern.value] : [];
  });
  return (file) => made.some((pattern) => pattern.test(file));
}

const GLOB_WORDS: ReadonlyMap<string, string> = new Map([
  ['**/', '(?:[^/]+/)*'],
  ['**', '.*'],
  ['*', '[^/]*'],
  ['?', '[^/]'],
  ['{', '(?:'],
  [',', '|'],
  ['}', ')'],
]);

export function globMatcherOf(globs: readonly string[]): (file: string) => boolean {
  return pathMatcherOf(
    globs.map((glob) => {
      const inside = glob.includes('{') && glob.includes('}');
      const source = glob.replaceAll(/\*\*\/|\*\*|[*?{},]|[\\^$.|+()[\]]/gu, (word) => {
        const known = '{},'.includes(word) && !inside ? undefined : GLOB_WORDS.get(word);
        return known ?? (word === ',' ? word : `\\${word}`);
      });
      return `^${source}$`;
    }),
  );
}
