export const INDEPENDENCE_LEVELS = Object.freeze([
  'cross-vendor',
  'same-vendor',
  'granted',
  'waived',
] as const);

export type Independence = (typeof INDEPENDENCE_LEVELS)[number];

export function isIndependence(text: string | undefined): text is Independence {
  return INDEPENDENCE_LEVELS.some((level) => level === text);
}
