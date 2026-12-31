import type { WorkOrder, WorkState } from '@better-effect/zf-model';
import { redFilesOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import { planHeadingsOf } from './measure-kit.ts';

const REMOVED_NOTE: Readonly<RegExp> = Object.freeze(/^(?:deleted|moved|removed)\b/iu);

export function plannedFilesOf(input: {
  readonly edits: boolean;
  readonly state: WorkState;
  readonly body: string;
  readonly markers: readonly Marker[];
}): Pick<WorkOrder, 'plannedFiles' | 'redFiles'> {
  const { edits, state, body, markers } = input;
  if (!edits) return {};

  const headings = planHeadingsOf(body);
  const removed = new Set(
    headings.filter((heading) => REMOVED_NOTE.test(heading.note)).map((heading) => heading.path),
  );
  const planned = [...new Set(headings.map((heading) => heading.path))].filter(
    (file) => !removed.has(file),
  );
  if (planned.length === 0) return {};

  const result: Pick<WorkOrder, 'plannedFiles' | 'redFiles'> = { plannedFiles: planned };
  if (state !== 'red') return result;

  const ready = markers.findLast((marker) => marker.key === 'plan-ready');
  const red = redFilesOf(ready?.body);
  return red.length === 0 ? result : { ...result, redFiles: red };
}
