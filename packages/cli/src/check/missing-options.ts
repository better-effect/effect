import { callsWithoutOption } from '../explicit-options.ts';
import type { CallWithoutOption } from '../explicit-options.ts';
import type { MissingOptionCounts } from '../report-model.ts';
import type { CheckFinding } from '../types.ts';
import type { OptionFile } from './migration-report.ts';

const OPTIONS = Object.freeze({
  all: Object.freeze({ name: 'concurrency', written: 'concurrency: 1' }),
  wire: Object.freeze({ name: 'onBuildFailure', written: "onBuildFailure: 'keep'" }),
  airlock: Object.freeze({ name: 'retryOnError', written: 'retryOnError: false' }),
});

function messageOf(name: CallWithoutOption['name']): string {
  const option = OPTIONS[name];
  const marker = String.fromCharCode(96);
  return `${marker}${name}(${marker} was written by the last upgrade without ${marker}${option.name}${marker}, so it does not keep the behaviour of Effect. Add ${marker}${option.written}${marker} to its options.`;
}

export function missingOptionFindings(
  text: string,
  { file, before }: Pick<OptionFile, 'file' | 'before'>,
): readonly CheckFinding[] {
  const calls = missingCallsOf(text, before);
  return calls.map((call) => ({
    rule: 'CK-16',
    file,
    line: call.line,
    message: messageOf(call.name),
  }));
}

function missingCallsOf(text: string, before: MissingOptionCounts): readonly CallWithoutOption[] {
  const calls = callsWithoutOption(text);
  if (calls === undefined) return [];
  const remaining = {
    all: Math.max(0, before.all),
    wire: Math.max(0, before.wire),
    airlock: Math.max(0, before.airlock),
  };
  const found: CallWithoutOption[] = [];
  for (const call of calls) {
    if (remaining[call.name] > 0) {
      remaining[call.name] -= 1;
    } else {
      found.push(call);
    }
  }
  return found;
}
