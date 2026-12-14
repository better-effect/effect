import type { ApiFinding } from './lint-api-model.ts';
import { compareText, thenBy } from './lint-api-signals-sites.ts';
export { compareText, thenBy } from './lint-api-signals-sites.ts';

export function byPosition(left: Pick<ApiFinding, 'file' | 'line'>, right: typeof left): number {
  return thenBy(compareText(left.file, right.file), () => left.line - right.line);
}
