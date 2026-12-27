export const settle = (succeed: boolean): Promise<number> =>
  new Promise<number>((done, fail) => {
    if (succeed) {
      done(1);
    } else {
      fail(new TypeError('failed'));
    }
  });
