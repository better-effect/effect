export const limit = 3;

export const isMissing = (value: number): boolean => Number.isNaN(value);

export const parseCount = (text: string): number => Number.parseInt(text, 10);
