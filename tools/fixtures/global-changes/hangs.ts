await new Promise<never>(() => {
  setInterval(() => undefined, 1_000);
});
