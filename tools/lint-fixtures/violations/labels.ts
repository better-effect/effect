export const firstEven = (groups: readonly (readonly number[])[]): number | undefined => {
  outer: for (const group of groups) {
    for (const value of group) {
      if (value % 2 === 0) {
        return value;
      }
      continue outer;
    }
  }
  return undefined;
};
