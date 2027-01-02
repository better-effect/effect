import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { InputFile } from './inputs.ts';

export interface SelfReviewRequest {
  readonly stage: WorkState;
  readonly labels: readonly string[];
  readonly folder: string;
  readonly revision: string;
}
function namesOf(labels: readonly string[], axis: string): readonly string[] {
  const prefix = `${axis}:`;
  return [
    ...new Set(
      labels
        .filter((label) => label.startsWith(prefix))
        .map((label) => label.slice(prefix.length))
        .filter((name) => /^[a-z][a-z0-9-]*$/u.test(name)),
    ),
  ].toSorted();
}
export function questionFiles({ stage, labels, folder }: SelfReviewRequest): readonly string[] {
  if (stage !== 'plan' && stage !== 'red' && stage !== 'green') return [];
  const names = [
    stage,
    ...namesOf(labels, 'scope').map((name) => `domain/${name}`),
    ...namesOf(labels, 'type').map((name) => `change/${name}`),
  ];
  return names.map((name) => `${folder}/common-knowledge/self-review/${name}.md`);
}
export function selfReview(
  git: Pick<GitPort, 'showFile'>,
  input: SelfReviewRequest,
): Op<readonly InputFile[]> {
  return op('author-self-review')(async (ctx) => {
    const pages: string[] = [];
    for (const path of questionFiles(input)) {
      const read = await ctx.use(attempt(git.showFile(input.revision, path)));
      if (read.kind !== 'ok' || read.value === undefined || read.value.trim() === '') continue;
      pages.push(`## ${path}\n\n${read.value.trim()}`);
    }
    if (pages.length === 0) return [];
    const text = `${pages.join('\n\n')}\n`;
    const revision = createHash('sha256').update(text).digest('hex');
    return [
      {
        name: 'self-review.md',
        path: 'inputs/self-review.md',
        what: `Use these questions before handoff. Prompt revision ${revision}.`,
        text,
      },
    ];
  });
}
