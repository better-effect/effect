import { createHash } from 'node:crypto';
import type { RunRecord, WorkOrder } from '@better-effect/zf-model';

type Seals = Pick<RunRecord, 'orderDigest' | 'plainOrderDigest'>;

function digestOf(order: WorkOrder): string {
  return createHash('sha256').update(JSON.stringify(order)).digest('hex');
}

export function orderSealOf(order: WorkOrder): Seals {
  return order.workflow === undefined
    ? { plainOrderDigest: digestOf(order) }
    : { orderDigest: digestOf(order) };
}

export function orderSealed(run: Seals): boolean {
  return run.orderDigest !== undefined || run.plainOrderDigest !== undefined;
}

export function orderChanged(run: Seals, stored: WorkOrder | undefined): boolean {
  const seals = [run.orderDigest, run.plainOrderDigest].filter((seal) => seal !== undefined);
  if (seals.length === 0) return false;
  return stored === undefined || !seals.includes(digestOf(stored));
}
