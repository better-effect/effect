import { expect } from '@rstest/core';
import type { DistFinding } from '../../src/dist-scan.ts';

const AWAIT_ID = 'be/no-top-level-await';

const SIDE_ID = 'be/side-effects';

type ExpectedFinding = Readonly<Record<keyof DistFinding, unknown>>;

export function awaitAt(
  file: string,
  line: number,
  message: unknown = expect.any(String),
): ExpectedFinding {
  return { id: AWAIT_ID, file, line, message };
}

export function sideFinding(message: string): DistFinding {
  return { id: SIDE_ID, file: 'package.json', line: 1, message };
}
