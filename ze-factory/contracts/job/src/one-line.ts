export function oneLineOf(text: string, max: number): string {
  const flat = text
    .replaceAll(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  return Array.from(flat).slice(0, max).join('');
}

export function firstLineOf(text: string, max: number): string {
  return oneLineOf(text.split('\n', 1)[0] ?? '', max);
}
