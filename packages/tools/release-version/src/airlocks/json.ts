import { airlockSync } from '@better-effect/kernel';
import { ReleaseVersionError } from '../errors.ts';
import type { Step } from '../errors.ts';

export function parseJson(text: string, file: string): Step<unknown> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    (thrown) => new ReleaseVersionError({ message: `${file} is not valid JSON`, cause: thrown }),
  );
}
