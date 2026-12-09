import { propertyOf } from '../guards.ts';

export function retryAfterOf(failure: unknown): number {
  const hint = propertyOf(failure, 'retryAfter');
  return typeof hint === 'number' && Number.isFinite(hint) && hint > 0 ? hint : 0;
}
