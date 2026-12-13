declare function work(): Promise<void>;

export const started = new Promise<void>(async (resolve) => {
  await work();
  resolve();
});
