import { expect } from '@rstest/core';

export const containing = (shape: Readonly<Record<string, unknown>>): unknown =>
  expect.objectContaining(shape);
