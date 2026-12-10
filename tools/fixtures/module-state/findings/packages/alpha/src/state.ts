let depth = 0;
export const DEFAULTS = { retries: 3 };
const word = /a+/gu;
// eslint-disable-next-line local/no-module-state -- fixture
let allowed = 1;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- fixture
const label = 'alpha';

export function read(text: string): string {
  depth += 1;
  allowed += depth;
  return `${label}:${String(word.test(text))}:${String(allowed)}`;
}
