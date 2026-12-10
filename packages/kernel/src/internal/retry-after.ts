import { isNumber, propertyOf } from '../guards.ts';

export function retryAfterOf(failure: unknown): number {
  const hint = propertyOf(failure, 'retryAfter', isNumber);
  return hint !== undefined && Number.isFinite(hint) && hint > 0 ? hint : 0;
}
