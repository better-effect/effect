import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';
import { classifyFrom } from '@better-effect/zf-process-rules';

export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['value'];
  return Object.keys(value).filter((key) =>
    key === 'batching'
      ? typeof value['batching'] !== 'boolean' || classifyFrom(value) === undefined
      : key !== 'classifyFrom' || classifyFrom(value) === undefined,
  );
}
