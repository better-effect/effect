import { panic } from '@better-effect/kernel';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from './cases.ts';
import type { ExpectedReport } from './cases.ts';

export const ID = 'no-unchecked-path';
export const MESSAGE_ID = 'uncheckedPath';
export const FILE = 'src/files.ts';
export const PLUGIN = 'probe';

export const lines = (...rows: string[]): string => rows.join('\n');

export const READ_FILE = "import { readFile } from 'node:fs/promises';";
export const READ_SYNC = "import { readFileSync } from 'node:fs';";
export const PATH = "import path from 'node:path';";
export const ARGV = "import { argv } from 'node:process';";
export const RESOLVE_WITHIN = "import { resolveWithin } from './airlocks/fs.ts';";
export const ROOT = "const ROOT = '/srv/files';";

interface Found {
  readonly call: string;
  readonly source: string;
  readonly argument: string;
}

function positionOf(code: string, finding: Found): readonly [number, number] {
  const start = code.indexOf(`${finding.call}(`);
  const index = start < 0 ? -1 : code.indexOf(finding.argument, start + finding.call.length + 1);
  if (index < 0) {
    return panic(new Error(`the case holds no "${finding.argument}" in a call of ${finding.call}`));
  }
  const before = code.slice(0, index);
  return [before.split('\n').length, index - (before.lastIndexOf('\n') + 1) + 1];
}

function found(code: string, finding: Found): ExpectedReport {
  const [line, column] = positionOf(code, finding);
  return reportAt(MESSAGE_ID, line, column, { source: finding.source, call: finding.call });
}

export function reported(
  id: string,
  name: string,
  code: string,
  ...findings: readonly Found[]
): InvalidCase {
  return {
    name: `[${id}] ${name}`,
    code,
    filename: FILE,
    errors: findings.map((finding) => found(code, finding)),
    output: null,
  };
}

export function silent(id: string, name: string, code: string): ValidCase {
  return { name: `[${id}] ${name}`, code, filename: FILE };
}
export const PARAMS_NAME = { source: 'req.params', argument: 'req.params.name' };
