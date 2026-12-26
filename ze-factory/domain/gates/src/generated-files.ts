import { globMatcherOf } from './path-patterns.ts';

const GENERATED: Readonly<RegExp> = Object.freeze(/\slinguist-generated(?:=true)?(?:\s|$)/u);

function patternOf(word: string): string {
  const name = word.startsWith('/') ? word.slice(1) : word;
  const anchored = word.startsWith('/') || name.includes('/');
  return anchored ? name : `**/${name}`;
}

export function generatedMatcher(attributes: string): (file: string) => boolean {
  const patterns = attributes
    .split(/\r?\n/u)
    .filter((line) => !line.startsWith('#') && GENERATED.test(line))
    .map((line) => patternOf(line.trim().split(/\s+/u)[0] ?? ''));
  return globMatcherOf(patterns);
}
