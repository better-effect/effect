const NAME: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9]*(?:[-:._][a-z0-9]+)*$/u);
const NAME_MAX = 60;
const NAMES_KEPT = 2000;
const EFFECT_INDEX: Readonly<RegExp> = Object.freeze(/:\d+(?=:)/u);
const GUARD = 'guard-';
export const OTHER_OP = 'other-op';
export const SLOT_TASK = 'slot-task';

const SKIPPED: ReadonlySet<string> = new Set([
  'run-director',
  'loop-ticks',
  'loop-nap',
  'loop-next-tick',
  'loop-settle-nap',
  'loop-guard',
  'loop-hook',
  'heavy-step',
  'heavy-beat',
  'claim-step',
]);

export interface OpLabel {
  readonly name: string;
  readonly spans: boolean;
}

function labelOf(name: string): OpLabel {
  if (name.startsWith(GUARD)) return { name: SLOT_TASK, spans: false };
  const plain = name.replace(EFFECT_INDEX, '');
  const known = plain.length <= NAME_MAX && NAME.test(plain);
  return { name: known ? plain : OTHER_OP, spans: !SKIPPED.has(name) };
}

export function opLabels(): (name: string) => OpLabel {
  const kept = new Map<string, OpLabel>();
  return (name) => {
    const found = kept.get(name);
    if (found !== undefined) return found;
    const made = labelOf(name);
    if (kept.size < NAMES_KEPT) kept.set(name, made);
    return made;
  };
}
