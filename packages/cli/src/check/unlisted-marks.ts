import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { idempotentCalls } from '../idempotent-marks.ts';
import type { IdempotentCall } from '../idempotent-marks.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report-model.ts';
import type { CheckFinding } from '../types.ts';
import { sha256 } from '../upgrade/files.ts';
import type { MarkedCall, MarkedFile, ReportFacts } from './migration-report.ts';

type Matches = (call: IdempotentCall, mark: MarkedCall) => boolean;

interface Unmatched {
  readonly calls: readonly IdempotentCall[];
  readonly marks: readonly MarkedCall[];
}

const sameOp: Matches = (call, mark) => call.op === mark.op;

const samePlace: Matches = (call, mark) => sameOp(call, mark) && call.line === mark.line;

function dropListed({ calls, marks }: Unmatched, matches: Matches): Unmatched {
  const left = [...calls];
  const unused = marks.filter((mark) => {
    const index = left.findIndex((call) => matches(call, mark));
    if (index >= 0) left.splice(index, 1);
    return index < 0;
  });
  return { calls: left, marks: unused };
}

function unlistedCalls(text: string, file: MarkedFile): readonly IdempotentCall[] {
  const calls = idempotentCalls(text);
  const excess = calls.length - file.callsBefore - file.marks.length;
  if (excess <= 0) return [];
  const byPlace = dropListed({ calls, marks: file.marks }, samePlace);
  return dropListed(byPlace, sameOp).calls.slice(-excess);
}

function messageOf(name: string): string {
  return `\`idempotent(\` in \`${name}\` was written by the last upgrade, but ${REPORT_DIR}/report.json does not list it. Check that the call is safe to repeat, then add it to \`idempotentMarks\` in that report.`;
}

export const unlistedMarkFindings = (
  cwd: string,
  files: readonly string[],
  report: ReportFacts | undefined,
  ports: Ports,
): Op<readonly CheckFinding[]> =>
  op('unlistedMarkFindings')(async (): Promise<readonly CheckFinding[]> => {
    const listed = new Set(files);
    const found: CheckFinding[] = [];
    for (const marked of report?.markedFiles ?? []) {
      if (!listed.has(marked.file)) continue;
      const read = await attempt(async () => ports.fs.readText(join(cwd, marked.file)));
      if (read.kind !== 'ok' || sha256(read.value) !== marked.sha256After) continue;
      found.push(
        ...unlistedCalls(read.value, marked).map((call) => ({
          rule: 'CK-18',
          file: marked.file,
          line: call.line,
          message: messageOf(call.op),
        })),
      );
    }
    return found;
  });
