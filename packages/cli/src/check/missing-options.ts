import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { EXPLICIT_OPTIONS, callsWithoutOption } from '../explicit-options.ts';
import type { CallWithoutOption } from '../explicit-options.ts';
import type { Ports } from '../ports.ts';
import type { MissingOptionCounts, OptionCallName } from '../report-model.ts';
import type { CheckFinding } from '../types.ts';
import { sha256 } from '../upgrade/files.ts';
import type { ReportFacts } from './migration-report.ts';

const NAMES: readonly OptionCallName[] = Object.freeze(['all', 'wire', 'airlock']);

function writtenCalls(text: string, before: MissingOptionCounts): readonly CallWithoutOption[] {
  const calls = callsWithoutOption(text) ?? [];
  return NAMES.flatMap((name) =>
    calls.filter((call) => call.name === name).slice(Math.max(0, before[name])),
  ).toSorted((a, b) => a.line - b.line);
}

function messageOf(name: OptionCallName): string {
  const { key, written } = EXPLICIT_OPTIONS[name];
  return `\`${name}(\` was written by the last upgrade without \`${key}\`, so it does not keep the behaviour of Effect. Add \`${written}\` to its options.`;
}

export const missingOptionFindings = (
  cwd: string,
  files: readonly string[],
  report: ReportFacts | undefined,
  ports: Ports,
): Op<readonly CheckFinding[]> =>
  op('missingOptionFindings')(async (): Promise<readonly CheckFinding[]> => {
    const listed = new Set(files);
    const found: CheckFinding[] = [];
    for (const { file, sha256After, before } of report?.optionFiles ?? []) {
      if (!listed.has(file)) continue;
      const read = await attempt(async () => ports.fs.readText(join(cwd, file)));
      if (read.kind !== 'ok' || sha256(read.value) !== sha256After) continue;
      found.push(
        ...writtenCalls(read.value, before).map((call) => ({
          rule: 'CK-16',
          file,
          line: call.line,
          message: messageOf(call.name),
        })),
      );
    }
    return found;
  });
