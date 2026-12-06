export function readValue(value: number | undefined): number {
  // eslint-disable-next-line @better-effect/no-generic-error -- eslint spelling of an oxlint rule
  if (value === undefined) throw new Error('no value');
  return value;
}
