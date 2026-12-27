export const toRecord = (name: string): { name: string } => ({ name });

export const greet = (name: string): string => `hello ${name}`;

export const hasKey = (record: object, key: string): boolean => Object.hasOwn(record, key);

export const fillSize = (options: { size?: number }): number => {
  options.size ||= 10;
  return options.size;
};

export const label = (count: number): string => {
  if (count === 0) {
    return 'none';
  }
  return count === 1 ? 'one' : 'many';
};

export const parseCount = (text: string): number => Number(text) + Number.parseInt(text, 10);

export const makeToken = (): symbol => Symbol('token');

export const doubleAll = (values: readonly number[]): number[] =>
  values.map((value) => {
    return value * 2;
  });

export const mark = (first: boolean, second: boolean, marks: string[]): void => {
  if (first) {
    marks.push('first');
  } else if (second) {
    marks.push('second');
  }
};
