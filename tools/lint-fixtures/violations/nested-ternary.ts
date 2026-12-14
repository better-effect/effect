export const label = (count: number): string =>
  count === 0 ? 'none' : count === 1 ? 'one' : 'many';
