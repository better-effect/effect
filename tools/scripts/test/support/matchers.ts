import { expect } from '@rstest/core';

export function containsAll(received: readonly unknown[], items: readonly unknown[]): void {
  expect(received).toEqual(expect.arrayContaining([...items]));
}
