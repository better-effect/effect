const fetchCount = (): Promise<number> => Promise.resolve(1);

(async () => {
  await fetchCount();
})();
