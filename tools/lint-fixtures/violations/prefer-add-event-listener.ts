export const watch = (signal: AbortSignal): void => {
  signal.onabort = () => undefined;
};
