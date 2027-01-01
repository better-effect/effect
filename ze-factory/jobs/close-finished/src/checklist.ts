import { notImplemented } from '@better-effect/kernel';
export interface ChecklistItem {
  readonly ticked: boolean;
  readonly issues: readonly number[];
}
export const checklistOf: (body: string) => readonly ChecklistItem[] = notImplemented;
