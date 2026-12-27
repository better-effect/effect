export const echo = (read: () => Promise<string>): Promise<string> =>
  read().then((text) => Promise.resolve(text));
