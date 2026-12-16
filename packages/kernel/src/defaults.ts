export const DEFAULT_ATTEMPT = 1;

export const DEFAULT_DETACH_GRACE = 30_000;

export const DEFAULT_RANDOM = (): number => Math.random();

export const DEFAULT_SIGNAL: AbortSignal = new AbortController().signal;
