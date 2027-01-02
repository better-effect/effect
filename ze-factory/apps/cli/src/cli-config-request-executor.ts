import { isString, propertyOf } from '@better-effect/kernel/guards';
import {
  DEFAULT_REQUEST_EXECUTOR,
  GATE_POLL_MIN_SECONDS,
  REQUEST_EXECUTOR_KINDS,
} from '@better-effect/zf-model';
import type { RequestExecutorConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'requestExecutor';
const WORKFLOW_FILE: Readonly<RegExp> = Object.freeze(
  /^\.github\/workflows\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.ya?ml$/u,
);
const MOST_RUNS = 20;

type WholeKey = 'maxRuns' | 'startSeconds' | 'limitMinutes' | 'pollSeconds';

export function requestExecutorIn(
  root: unknown,
  problems: string[],
): { readonly requestExecutor?: RequestExecutorConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const word = <A extends string>(
    key: 'kind' | 'workflow',
    fallback: A,
    read: (text: string) => A | undefined,
  ): A => {
    if (!Object.hasOwn(section, key)) return fallback;
    const text = propertyOf(section, key, isString);
    const found = text === undefined ? undefined : read(text);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? fallback;
  };
  const whole = (key: WholeKey, min: number, max = Number.MAX_SAFE_INTEGER): number => {
    const found = wholeIn(section, key, DEFAULT_REQUEST_EXECUTOR[key], min);
    if (found !== undefined && found <= max) return found;
    problems.push(`${KEY}.${key}`);
    return DEFAULT_REQUEST_EXECUTOR[key];
  };
  return {
    requestExecutor: {
      kind: word('kind', DEFAULT_REQUEST_EXECUTOR.kind, (text) =>
        REQUEST_EXECUTOR_KINDS.find((kind) => kind === text),
      ),
      workflow: word<string>('workflow', DEFAULT_REQUEST_EXECUTOR.workflow, (text) =>
        WORKFLOW_FILE.test(text) ? text : undefined,
      ),
      maxRuns: whole('maxRuns', 1, MOST_RUNS),
      startSeconds: whole('startSeconds', 1),
      limitMinutes: whole('limitMinutes', 1),
      pollSeconds: whole('pollSeconds', GATE_POLL_MIN_SECONDS),
    },
  };
}
