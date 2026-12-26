import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readOf } from '@better-effect/zf-model';
import type { Read } from '@better-effect/zf-model';
import { issueText } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { cutJSONList, LIST_NOTE, shortened, workComments } from './input-cut.ts';
import { askedOf, input, json } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext } from './request-kinds.ts';
import { checkStateOf } from './snapshot.ts';
import { watchedOf } from '@better-effect/zf-ports';

export type IssueRequest = Extract<InputRequest, { number: number }>;
export type PullRequestRef = IssueRequest;

function failedFile(
  name: string,
  error: { readonly class: string; readonly message: string },
): InputFile {
  return input(
    name,
    'The error of a request that failed.',
    `request failed: ${error.class}: ${error.message}\n`,
  );
}

export function asked(
  request: InputRequest,
  names: readonly string[],
  result: Read<readonly InputFile[]>,
): Gathered {
  if (result.ok) return { files: result.value, failed: [] };
  const [first = ''] = names;
  return {
    files: [failedFile(first, result.error)],
    failed: [{ asked: askedOf(request), file: first }],
  };
}

export function gatherIssue(
  context: Pick<RequestContext, 'tracker'>,
  request: IssueRequest,
  names: readonly string[],
): Op<Gathered> {
  const [first = '', second = ''] = names;
  const label = `#${String(request.number)}`;
  return op('gather-issue')(async (ctx) => {
    const { issue, comments } = await ctx.use(
      all({
        issue: readOf(watchedOf(context.tracker).issue(request.number)),
        comments: readOf(watchedOf(context.tracker).comments(request.number)),
      }),
    );
    if (!issue.ok) return asked(request, [first], issue);
    const head = input(
      first,
      `The title, state, labels and body of ${label}.`,
      issueText(issue.value),
    );
    if (!comments.ok) {
      const gathered = asked(request, [second], comments);
      return { files: [head, ...gathered.files], failed: gathered.failed };
    }
    const work = workComments(comments.value);
    return {
      files: [
        head,
        input(
          second,
          `Every comment of ${label}. ${LIST_NOTE}${work.note}`,
          json(cutJSONList('comments', work.kept, shortened).value),
        ),
      ],
      failed: [],
    };
  });
}

export function gatherPull(
  context: Pick<RequestContext, 'tracker'>,
  request: PullRequestRef,
  names: readonly string[],
): Op<Gathered> {
  const [first = '', second = '', third = '', fourth = '', fifth = ''] = names;
  const label = `the PR #${String(request.number)}`;
  return op('gather-pr')(async (ctx) => {
    const { pull, comments } = await ctx.use(
      all({
        pull: readOf(watchedOf(context.tracker).pull(request.number)),
        comments: readOf(watchedOf(context.tracker).pullComments(request.number)),
      }),
    );
    if (!pull.ok) return asked(request, names, pull);
    if (!comments.ok) return asked(request, names, comments);
    const { reviews, reviewComments, checks, ...view } = pull.value;
    return {
      files: [
        input(first, `${label}: number, title, body, state and head.`, json(view)),
        input(
          second,
          `Every comment of ${label}. ${LIST_NOTE}`,
          json(cutJSONList('comments', comments.value, shortened).value),
        ),
        input(
          third,
          `Every review of ${label}. ${LIST_NOTE}`,
          json(cutJSONList('reviews', reviews, shortened).value),
        ),
        input(
          fourth,
          `Every inline review comment of ${label}. ${LIST_NOTE}`,
          json(cutJSONList('comments', reviewComments, shortened).value),
        ),
        input(
          fifth,
          `Each check of the head of ${label}.`,
          json(
            checks.map((c) => ({
              name: c.name,
              state: checkStateOf(c),
              link: c.link,
              runId: c.runId,
            })),
          ),
        ),
      ],
      failed: [],
    };
  });
}
