export const sign = (value: number): string => {
  if (value < 0) {
    return 'negative';
  } else {
    return 'not negative';
  }
};
