import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobFault } from './contract.ts';
import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';
export interface Settings {
  readonly tracking: number;
  readonly since: string;
  readonly prompts: readonly string[];
}
export function settings(value: JSONValue | undefined): Settings | undefined {
  if (!isRecord(value)) return undefined;
  const { tracking, since, prompts } = value;
  if (typeof tracking !== 'number' || !Number.isSafeInteger(tracking) || tracking <= 0)
    return undefined;
  if (typeof since !== 'string' || !since.endsWith('Z') || !Number.isFinite(Date.parse(since)))
    return undefined;
  if (!validPaths(prompts)) return undefined;
  return { tracking, since, prompts: [...new Set(prompts)].toSorted() };
}
export function optionProblems(value: JSONValue): readonly string[] {
  return settings(value)
    ? []
    : ['review-learning needs a tracking issue, UTC start and relative prompt paths'];
}

function validPaths(prompts: unknown): prompts is readonly string[] {
  return (
    Array.isArray(prompts) &&
    prompts.length > 0 &&
    prompts.every((p: unknown) => typeof p === 'string' && /^[\w-]+(?:\/[\w-]+)*\.md$/u.test(p))
  );
}

export function promptRevision(
  ports: JobPassPorts,
  options: Settings,
): Op<string | undefined, JobFault> {
  return op<{ errors: JobFault }>('learning-prompt-revision')(async (ctx) => {
    const contents: string[] = [];
    const { baseRef } = ports.state();
    for (const path of options.prompts) {
      const body = await ctx.use(
        ports.git.showFile(baseRef, `${ports.setup.config.processFolder}/${path}`),
      );
      if (body === undefined) return undefined;
      contents.push(body);
    }
    return createHash('sha256')
      .update(
        JSON.stringify([
          options.since,
          options.prompts,
          contents,
          ...(ports.comparison ? [ports.comparison.revision] : []),
        ]),
      )
      .digest('hex');
  });
}
