export const lengthOf = (read: () => Promise<string>): Promise<number> =>
  read().then((text) => text.length);
