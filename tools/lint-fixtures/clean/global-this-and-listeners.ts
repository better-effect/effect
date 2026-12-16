export const href = (): string => globalThis.location.href;

export const watch = (signal: AbortSignal, onAbort: () => void): void => {
  signal.addEventListener('abort', onAbort);
};
