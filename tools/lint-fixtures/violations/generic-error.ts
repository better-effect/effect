export function readValue(value: number | undefined): number {
  if (value === undefined) throw new Error('no value');
  return value;
}

export class FixtureFailure extends Error {}
