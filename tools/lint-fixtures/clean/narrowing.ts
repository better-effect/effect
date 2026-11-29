export const toLabel = (input: unknown): string => {
  if (typeof input === 'string') {
    return input;
  }
  if (typeof input === 'number') {
    return String(input);
  }
  return 'unknown';
};
