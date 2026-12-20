import { parseJson } from '@better-effect/tools-io';
import type { WorkOrder } from '@better-effect/zf-model/internal/documents.ts';
import { isWorkOrder, workOrderProblems } from './order-schema.ts';

export function orderProblems(value: unknown): readonly string[] {
  return workOrderProblems(value);
}

export function parseWorkOrder(text: string): WorkOrder | undefined {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' && isWorkOrder(parsed.value) ? parsed.value : undefined;
}
