export const mark = (first: boolean, second: boolean, marks: string[]): void => {
  if (first) {
    marks.push('first');
  } else {
    if (second) {
      marks.push('second');
    }
  }
};
