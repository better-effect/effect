export const CLAUDE_FAMILIES: readonly string[] = Object.freeze([
  'opus',
  'sonnet',
  'haiku',
  'fable',
]);

const FAMILY_ID: Readonly<RegExp> = Object.freeze(/^claude-(opus|sonnet|haiku|fable)(?:-|$)/u);

export function isFamilyName(model: string): boolean {
  return CLAUDE_FAMILIES.includes(model);
}

export function familyOf(model: string): string | undefined {
  return isFamilyName(model) ? model : FAMILY_ID.exec(model.toLowerCase())?.[1];
}

export function sameModelOrFamily(left: string, right: string): boolean {
  if (left === right) return true;
  return (
    (isFamilyName(left) && familyOf(right) === left) ||
    (isFamilyName(right) && familyOf(left) === right)
  );
}

export function idOfModel(model: string): string {
  return isFamilyName(model) ? `claude-${model}` : model;
}
