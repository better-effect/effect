import { err, ok } from '@better-effect/kernel';
import type { Clock, OpResult } from '@better-effect/kernel';
import type {
  DatedBlocker,
  GroupRun,
  IssueSnapshot,
  PullSnapshot,
  QueueState,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';
import { isoOf } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { bench } from './fake-bench.ts';
import { refBook } from './fake-ref-book.ts';
import { searchIssues } from './fake-search.ts';
import { fakeReviewMethods } from './fake-review-methods.ts';
import { endedOf } from './fake-tracker-types.ts';
import type { FakeTracker, TrackerSeed, VerdictStatus } from './fake-tracker-types.ts';
import {
  READS,
  fault,
  notFound,
  ownComment,
  ownReview,
  pullLabelBook,
  labelBook,
  conversationOf,
  listReads,
  parentReads,
} from './fake-tracker-parts.ts';

export const FIRST_COMMENT_ID = 1000;

export function fakeTracker(seed: TrackerSeed, clock: Clock): FakeTracker {
  const b = bench<keyof TrackerPort, TrackerError>();
  const issues = new Map<number, IssueSnapshot>((seed.issues ?? []).map((i) => [i.number, i]));
  const parents = new Map(Object.entries(seed.parents ?? {}).map(([k, v]) => [Number(k), v]));
  const pulls = new Map<number, PullSnapshot>((seed.pulls ?? []).map((p) => [p.number, p]));
  const authors = new Map<number, string>(
    Object.entries(seed.authors ?? {}).map(([n, who]) => [Number(n), who]),
  );
  const comments = new Map<number, TrackerComment[]>();
  for (const [n, list] of Object.entries(seed.comments ?? {})) comments.set(Number(n), [...list]);
  const blockers = new Map<number, DatedBlocker[]>();
  for (const [n, list] of Object.entries(seed.blockers ?? {})) blockers.set(Number(n), [...list]);
  const book = pullLabelBook(seed.pullLabels);
  const refs = refBook(seed.refs ?? []);
  const statuses: VerdictStatus[] = [];
  let commentCount = 0;
  let numberCount = Math.max(0, ...issues.keys(), ...pulls.keys());
  const now = (): string => isoOf(clock.now());
  const missing = notFound;
  const labelsBook = labelBook(seed, now);
  const withIssue = <A>(
    n: number,
    write: boolean,
    use: (issue: IssueSnapshot) => A,
  ): OpResult<A, TrackerError> => {
    const found = issues.get(n);
    return found === undefined ? err(missing(`issue ${String(n)}`, write)) : ok(use(found));
  };
  const patchIssue = (n: number, patch: Partial<IssueSnapshot>): void => {
    const found = issues.get(n);
    if (found !== undefined && patch.labels !== undefined)
      labelsBook.patch(n, found.labels, patch.labels);
    if (found !== undefined) issues.set(n, { ...found, ...patch });
  };
  const withPull = <A>(
    n: number,
    write: boolean,
    use: (pull: PullSnapshot) => A,
  ): OpResult<A, TrackerError> => {
    const found = pulls.get(n);
    return found === undefined ? err(missing(`pull ${String(n)}`, write)) : ok(use(found));
  };
  const patchPull = (n: number, patch: Partial<PullSnapshot>): void => {
    const found = pulls.get(n);
    if (found !== undefined) pulls.set(n, { ...found, ...patch });
  };
  const addComment = (n: number, comment: TrackerComment): void => {
    comments.set(n, [...(comments.get(n) ?? []), comment]);
  };
  const post = (n: number, body: string): { readonly id: number; readonly url: string } => {
    const id = FIRST_COMMENT_ID + commentCount;
    commentCount += 1;
    const url = `https://github.com/${seed.repository}/issues/${String(n)}#issuecomment-${String(id)}`;
    const at = now();
    addComment(n, ownComment({ id, url, author: seed.login, at, body }));
    return { id, url };
  };
  const findComment = (id: number): { n: number; comment: TrackerComment } | undefined => {
    for (const [n, list] of comments) {
      const comment = list.find((item) => item.id === id);
      if (comment !== undefined) return { n, comment };
    }
    return undefined;
  };
  const done = ok(undefined);
  const inv = b.invoke;
  const reviewFake = fakeReviewMethods(seed, b, issues, pulls, now);
  return {
    ...reviewFake.methods,
    ...listReads({ invoke: inv, seed, issues, authors }),
    ...parentReads({ invoke: inv, seed, issues, authors }),
    calls: b.calls,
    before: (method, fn) => {
      b.before(method, fn);
    },
    failNext: (method, failureClass, options) => {
      const error = fault(
        `fake ${method} failed: ${failureClass}`,
        failureClass,
        undefined,
        !READS.has(method),
      );
      b.failNext(method, error, options?.applied ?? false);
    },
    commentsOf: (n) => comments.get(n) ?? [],
    labelsOf: (n) => issues.get(n)?.labels ?? [],
    refs: () => refs.given(),
    dependenciesOf: (n) => (blockers.get(n) ?? []).map((blocker) => blocker.number),
    issueOf: (n) => issues.get(n),
    pullOf: (n) => pulls.get(n),
    pullLabelsOf: (n) => book.of(n),
    statuses: () => statuses,
    addComment,
    setLabels: (n, labels) => {
      patchIssue(n, { labels });
    },
    login: () => inv('login', [], () => ok(seed.login)),
    canWrite: () => inv('canWrite', [], () => ok(seed.canWrite ?? true)),
    issue: (n) => inv('issue', [n], () => withIssue(n, false, (issue) => issue)),
    labelTimes: (n, label) =>
      inv('labelTimes', [n, label], () => withIssue(n, false, () => labelsBook.read(n, label))),
    changedComments: (since) =>
      inv('changedComments', [since], () =>
        ok(
          [...comments.values()].flat().filter((c) => Date.parse(c.updatedAt) >= Date.parse(since)),
        ),
      ),
    comments: (n, since) =>
      inv('comments', since === undefined ? [n] : [n, since], () =>
        ok((comments.get(n) ?? []).filter((c) => since === undefined || c.updatedAt >= since)),
      ),
    pull: (n) =>
      inv('pull', [n], () =>
        withPull(n, false, (pull) => ({
          ...pull,
          checks: [...pull.checks, ...(seed.commitStatuses?.[n] ?? [])],
        })),
      ),
    pullComments: (pr) =>
      inv('pullComments', [pr], () =>
        withPull(pr, false, (pull) => conversationOf(pull.reviewComments, comments.get(pr))),
      ),
    openPullOf: (branch) =>
      inv('openPullOf', [branch], () =>
        ok([...pulls.values()].find((p) => p.branch === branch && p.state === 'open')?.number),
      ),
    endedPullOf: (branch) =>
      inv('endedPullOf', [branch], () =>
        ok(
          endedOf(
            [...pulls.values()].filter((p) => p.branch === branch),
            seed.repository,
          ),
        ),
      ),
    queueState: (pr) =>
      inv('queueState', [pr], () =>
        withPull(
          pr,
          false,
          (pull): QueueState =>
            seed.queues?.[pr] ?? { state: 'none', headSha: pull.headSha, entry: null, events: [] },
        ),
      ),
    groupRuns: (pr, removedAt) =>
      inv('groupRuns', [pr, removedAt], () =>
        withPull(pr, false, (): readonly GroupRun[] => seed.groupRuns?.[pr] ?? []),
      ),
    dependents: (n) =>
      inv('dependents', [n], () =>
        ok(
          [...issues.values()]
            .filter((issue) => blockers.get(issue.number)?.some((link) => link.number === n))
            .map(({ number, state, labels }) => ({ number, open: state === 'open', labels })),
        ),
      ),
    dependencies: (n) => inv('dependencies', [n], () => ok(blockers.get(n) ?? [])),
    claimRefs: () => inv('claimRefs', [], () => ok(refs.claims())),
    questionRefs: () => inv('questionRefs', [], () => ok(refs.questions())),
    createRef: (ref, sha, after) =>
      inv('createRef', after === undefined ? [ref, sha] : [ref, sha, after], () =>
        ok(refs.create(ref)),
      ),
    deleteRef: (ref, after) =>
      inv('deleteRef', after === undefined ? [ref] : [ref, after], () => ok(refs.remove(ref))),
    postComment: (n, body) => inv('postComment', [n, body], () => ok(post(n, body))),
    editComment: (id, body) =>
      inv('editComment', [id, body], () => {
        const found = findComment(id);
        if (found === undefined) {
          return err(fault(`comment ${String(id)} not found`, 'invalid-transition', 404, true));
        }
        const list = comments.get(found.n) ?? [];
        comments.set(
          found.n,
          list.map((c) => (c.id === id ? { ...c, body, updatedAt: now() } : c)),
        );
        return done;
      }),
    deleteComment: (id) =>
      inv('deleteComment', [id], () => {
        const found = findComment(id);
        if (found === undefined) {
          return err(fault(`comment ${String(id)} not found`, 'invalid-transition', 404, true));
        }
        comments.set(
          found.n,
          (comments.get(found.n) ?? []).filter((c) => c.id !== id),
        );
        return done;
      }),
    assign: (n) =>
      inv('assign', [n], () =>
        withIssue(n, true, (issue) => {
          patchIssue(n, { assignees: [...new Set([...issue.assignees, seed.login])] });
        }),
      ),
    swapLabel: (n, from, to) =>
      inv('swapLabel', [n, from, to], () => {
        const issue = issues.get(n);
        if (issue === undefined) return err(missing(`issue ${String(n)}`, true));
        if (!issue.labels.includes(from)) {
          return err(fault(`label ${from} not on ${String(n)}`, 'invalid-transition', 422, true));
        }
        patchIssue(n, { labels: [...issue.labels.filter((l) => l !== from), to] });
        return done;
      }),
    addLabel: (n, label) =>
      inv('addLabel', [n, label], () =>
        withIssue(n, true, (issue) => {
          patchIssue(n, { labels: [...new Set([...issue.labels, label])] });
        }),
      ),
    removeLabel: (n, label) =>
      inv('removeLabel', [n, label], () =>
        withIssue(n, true, (issue) => {
          patchIssue(n, { labels: issue.labels.filter((l) => l !== label) });
        }),
      ),
    editIssueBody: (n, body) =>
      inv('editIssueBody', [n, body], () =>
        withIssue(n, true, () => {
          patchIssue(n, { body });
        }),
      ),
    openPull: (input) =>
      inv(
        'openPull',
        [{ branch: input.branch, title: input.title, body: input.body, draft: input.draft }],
        () => {
          numberCount += 1;
          pulls.set(numberCount, {
            number: numberCount,
            title: input.title,
            url: `https://github.com/${seed.repository}/pull/${String(numberCount)}`,
            body: input.body,
            draft: input.draft,
            state: 'open',
            mergeable: 'MERGEABLE',
            mergeState: 'clean',
            branch: input.branch,
            headRepository: seed.repository,
            trusted: true,
            headSha: 'f'.repeat(40),
            checks: [],
            reviews: [],
            reviewComments: [],
          });
          return ok(numberCount);
        },
      ),
    markReady: (pr) =>
      inv('markReady', [pr], () =>
        withPull(pr, true, () => {
          patchPull(pr, { draft: false });
        }),
      ),
    closePull: (pr) =>
      inv('closePull', [pr], () =>
        withPull(pr, true, () => {
          patchPull(pr, { state: 'closed' });
        }),
      ),
    editPullBody: (pr, body) =>
      inv('editPullBody', [pr, body], () =>
        withPull(pr, true, () => {
          patchPull(pr, { body });
        }),
      ),
    postReview: (pr, reviewJSON) =>
      inv('postReview', [pr, reviewJSON], () =>
        withPull(pr, true, (pull) => {
          const id = FIRST_COMMENT_ID + commentCount;
          commentCount += 1;
          patchPull(pr, {
            reviews: [
              ...pull.reviews,
              ownReview({ id, author: seed.login, pull, body: reviewJSON, at: now() }),
            ],
          });
        }),
      ),
    setVerdictStatus: (sha, state, description) =>
      inv('setVerdictStatus', [sha, state, description], () => {
        statuses.push({ sha, state, description });
        return done;
      }),
    fileIssue: (input) =>
      inv('fileIssue', [{ title: input.title, body: input.body, labels: input.labels }], () => {
        numberCount += 1;
        authors.set(numberCount, seed.login);
        labelsBook.patch(numberCount, [], input.labels);
        issues.set(numberCount, {
          number: numberCount,
          restId: 100_000 + numberCount,
          title: input.title,
          url: `https://github.com/${seed.repository}/issues/${String(numberCount)}`,
          state: 'open',
          labels: input.labels,
          body: input.body,
          createdAt: now(),
          assignees: [],
        });
        return ok({ number: numberCount });
      }),
    parentIssue: (n) => inv('parentIssue', [n], () => ok(parents.get(n) ?? null)),
    addSubIssue: (parent, childRestID) =>
      inv('addSubIssue', [parent, childRestID], () => {
        const child = [...issues.values()].find((i) => i.restId === childRestID);
        if (child !== undefined && !parents.has(child.number)) parents.set(child.number, parent);
        return done;
      }),
    addDependency: (n, blocker) =>
      inv('addDependency', [n, blocker], () => {
        const open = issues.get(blocker)?.state !== 'closed';
        const labels = issues.get(blocker)?.labels ?? [];
        const known = (blockers.get(n) ?? []).some((x) => x.number === blocker);
        blockers.set(n, [
          ...(blockers.get(n) ?? []).filter((x) => x.number !== blocker),
          { number: blocker, open, labels },
        ]);
        return ok(known ? ('exists' as const) : ('added' as const));
      }),
    removeDependency: (n, blocker) =>
      inv('removeDependency', [n, blocker], () => {
        blockers.set(
          n,
          (blockers.get(n) ?? []).filter((x) => x.number !== blocker),
        );
        return done;
      }),
    closeIssue: (n, reason) =>
      inv('closeIssue', [n, reason], () =>
        withIssue(n, true, () => {
          patchIssue(n, { state: 'closed' });
        }),
      ),
    unresolvedThreads: (pr) =>
      inv('unresolvedThreads', [pr], () =>
        ok(reviewFake.unresolved(pr) ?? seed.threads?.[pr] ?? 0),
      ),
    reviewDecision: (pr) => inv('reviewDecision', [pr], () => ok(seed.decisions?.[pr] ?? '')),
    newestQuestion: (queue) => inv('newestQuestion', [queue], () => ok(seed.newestQuestion ?? 0)),
    queuePull: (pr, head) => inv('queuePull', [pr, head ?? null], () => done),
    enqueuePull: (pr, head) => inv('enqueuePull', [pr, head ?? null], () => done),
    updateBranch: (pr) => inv('updateBranch', [pr], () => done),
    rerunVerdict: (pr, head) => inv('rerunVerdict', [pr, head], () => done),
    rerunFailedJobs: (runID) => inv('rerunFailedJobs', [runID], () => done),
    dismissReview: (pr, review, message) => inv('dismissReview', [pr, review, message], () => done),
    pullLabels: (pr) =>
      inv('pullLabels', [pr], () =>
        withPull(pr, false, (pull) => ({
          number: pull.number,
          state: pull.state === 'open' ? ('open' as const) : ('closed' as const),
          body: pull.body,
          labels: book.of(pr),
        })),
      ),
    labelPull: (pr, change) =>
      inv('labelPull', [pr, { add: [...change.add], remove: [...change.remove] }], () =>
        withPull(pr, true, () => {
          book.change(pr, change);
        }),
      ),
    sweepLog: () =>
      inv('sweepLog', [], () =>
        ok(seed.sweepLog === undefined ? undefined : { number: seed.sweepLog }),
      ),
    search: (query) => inv('search', [query], () => ok(searchIssues([...issues.values()], query))),
    issuesCreatedBy: (login, since) =>
      inv('issuesCreatedBy', [login, since], () =>
        ok(
          [...issues.values()]
            .filter(
              (i) =>
                authors.get(i.number) === login && Date.parse(i.createdAt) >= Date.parse(since),
            )
            .map((i) => ({
              number: i.number,
              title: i.title,
              state: i.state === 'closed' ? ('closed' as const) : ('open' as const),
              body: i.body,
              createdAt: i.createdAt,
            })),
        ),
      ),
    failedLog: (runID) => inv('failedLog', [runID], () => ok('')),
  };
}
