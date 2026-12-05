export const collect = (items: readonly string[], sink: string[]): void => {
  items.forEach((item) => {
    sink.push(item);
  });
};
