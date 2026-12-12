export const attempt = (run: () => number): string => {
  try {
    return String(run());
  } catch (cause) {
    return String(cause);
  }
};
