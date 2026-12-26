import { settleSync } from '@better-effect/kernel';

export function pathMatcherOf(patterns: readonly string[]): (file: string) => boolean {
  const made = patterns.flatMap((source) => {
    const pattern = settleSync(() => new RegExp(source, 'u'));
    return pattern.kind === 'ok' ? [pattern.value] : [];
  });
  return (file) => made.some((pattern) => pattern.test(file));
}
