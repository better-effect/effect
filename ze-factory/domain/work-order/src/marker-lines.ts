import type { OrderMarkerRow, WorkOrder } from '@better-effect/zf-model';
import { allowedMarkersOf, resolveCodes } from '@better-effect/zf-process-rules';
import type { CodeLookup } from '@better-effect/zf-process-rules';

const NONE_KEY = 'none';
const NONE_TEXT = 'a comment that starts with no marker word.';

function markerLine(order: WorkOrder, key: string): string {
  if (key === NONE_KEY) return `- \`${key}\`: ${NONE_TEXT}`;
  const text = order.markerRows?.find((row) => row.key === key)?.text;
  return text === undefined
    ? `- \`${key}\`: this order holds no text. Read the row of the key in the markers file.`
    : `- \`${key}\`: ${text}`;
}

export function markerRowsOf(
  order: Pick<WorkOrder, 'state'>,
  texts: ReadonlyMap<string, string>,
  codes: CodeLookup,
): readonly OrderMarkerRow[] {
  return allowedMarkersOf(order.state).flatMap((key) => {
    const text = texts.get(key);
    return text === undefined ? [] : [{ key, text: resolveCodes(text, codes) }];
  });
}

export function markerLines(order: WorkOrder): readonly string[] {
  return [
    '',
    '### The markers of this state',
    '',
    'Each row gives the key and the first line of the comment.',
    '',
    ...allowedMarkersOf(order.state).map((key) => markerLine(order, key)),
  ];
}
