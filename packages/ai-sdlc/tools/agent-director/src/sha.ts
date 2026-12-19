export const SHA_PREFIX_MIN = 7;

export function sameSha(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined || a === '' || b === '') return false;
  if (a === b) return true;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return shorter.length >= SHA_PREFIX_MIN && longer.startsWith(shorter);
}
