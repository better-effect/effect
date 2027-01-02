import { panic } from '@better-effect/kernel';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from './cases.ts';
import type { ExpectedReport } from './cases.ts';

export const ID = 'no-io-outside-op';
export const MESSAGE_ID = 'ioOutsideOp';
export const FILE = 'packages/cli/src/load.ts';
export const FIX_MARK = '. Fix: ';

export const lines = (...rows: string[]): string => rows.join('\n');

export const CORE_AIRLOCK = "import { airlock } from '@better-effect/core';";
export const CORE_SYNC = "import { airlockSync } from '@better-effect/core';";
export const CORE_OP = "import { op } from '@better-effect/core';";
export const EDGE_ATTEMPT = "import { attempt } from './airlocks/net.ts';";
export const SYNC_DOOR = "import { hasEntry } from './airlocks/files.ts';";
export const NET_WRAPPER = "const net = airlock({ classify: () => 'defect' });";

interface Found {
  readonly needle: string;
  readonly fn: string;
  readonly call: string;
  readonly nth?: number;
}

function positionOf(code: string, needle: string, nth: number): readonly [number, number] {
  let index = -1;
  for (let seen = 0; seen < nth; seen += 1) index = code.indexOf(needle, index + 1);
  if (index < 0) return panic(new Error(`the case holds no "${needle}" number ${String(nth)}`));
  const before = code.slice(0, index);
  return [before.split('\n').length, index - (before.lastIndexOf('\n') + 1) + 1];
}

function found(code: string, finding: Found): ExpectedReport {
  const [line, column] = positionOf(code, finding.needle, finding.nth ?? 1);
  return reportAt(MESSAGE_ID, line, column, { fn: finding.fn, call: finding.call });
}

export function reported(
  id: string,
  name: string,
  code: string,
  findings: readonly Found[],
  filename: string = FILE,
): InvalidCase {
  return {
    name: `[${id}] ${name}`,
    code,
    filename,
    errors: findings.map((finding) => found(code, finding)),
    output: null,
  };
}

export function silent(id: string, name: string, code: string, filename: string = FILE): ValidCase {
  return { name: `[${id}] ${name}`, code, filename };
}
