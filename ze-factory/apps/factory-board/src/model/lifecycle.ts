export interface ProcessStep {
  readonly title: string;
  readonly body: string;
  readonly targets: readonly string[];
}
export interface ProcessEntry {
  readonly file: string;
  readonly title: string;
  readonly category: 'Task' | 'Route' | 'Responsibility' | 'Repository step' | 'Entry';
  readonly steps: readonly ProcessStep[];
  readonly related: readonly string[];
}
declare const __FACTORY_LIFECYCLE__: string;

function snapshot(): readonly ProcessEntry[] {
  if (typeof __FACTORY_LIFECYCLE__ === 'undefined') return [];
  const items: unknown = JSON.parse(__FACTORY_LIFECYCLE__);
  const valid = (value: unknown): value is readonly ProcessEntry[] =>
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        'file' in item &&
        'steps' in item &&
        Array.isArray(item.steps),
    );
  return valid(items) ? items : [];
}
export const lifecycle = Object.freeze(snapshot());
