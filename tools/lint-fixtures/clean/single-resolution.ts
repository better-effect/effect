export const once = async (flag: boolean): Promise<number> =>
  new Promise<number>((resolve) => {
    if (flag) {
      resolve(1);
      return;
    }
    resolve(2);
  });

export const collectItems = (items: readonly number[]): number[] => {
  const out: number[] = [];
  for (const item of items) {
    out.push(item);
  }
  return out;
};
