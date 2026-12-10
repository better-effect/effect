export const twice = new Promise<number>((resolve) => {
  resolve(1);
  resolve(2);
});
