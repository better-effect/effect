import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { staysParked, UNSTAGED_EXCLUDED_LABELS } from '@better-effect/zf-claims';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import { HOUR_MS, firstLineOf, tried } from '@better-effect/zf-model';
import type { IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import {
  STAGE_PREFIX,
  classifyFrom,
  labelCatalog,
  workLabelAdditions,
} from '@better-effect/zf-process-rules';
import { freshPullStands, mayWriteOn, showsClosing } from './link.ts';
import { stageOf } from './pull-facts.ts';
import type { PullFacts } from './pull-facts.ts';
import { WRITTEN_BY } from './return-item.ts';

const LABELLED_MAX = 200;
const PERSON_WORDS = Object.freeze(
  /\b(?:persons?|humans?|owners?|desks?|by hand|manuals?|myself|valorkin|do not start|not yet|on hold)\b/iu,
);

type Adopted = 'adopted' | 'changed' | 'for-a-person';

export function namesPerson(text: string): boolean {
  return PERSON_WORDS.test(text);
}

function labelledOf(value: unknown): readonly number[] {
  if (!isRecord(value) || value['version'] !== 1) return [];
  const { labelled } = value;
  return isArray(labelled) ? labelled.filter((each) => typeof each === 'number') : [];
}

const hasStage = (labels: readonly string[]): boolean =>
  labels.some((label) => label.startsWith(STAGE_PREFIX));

function dueIssue(facts: PullFacts): number | undefined {
  const { issue, morePulls = false } = facts.input;
  if (!mayWriteOn(facts) || morePulls || issue === undefined || hasStage(issue.labels)) {
    return undefined;
  }
  return showsClosing(facts.input.pull.body, issue.number) ? issue.number : undefined;
}

interface Asked {
  readonly pull: number;
  readonly firstLine: string;
  readonly labelled: readonly number[];
}

function isForAPerson(ports: JobPassPorts, issue: IssueSnapshot, asked: Asked) {
  return op<{ errors: JobFault }>('pr-care-left-to-read')(async (ctx): Promise<boolean> => {
    const { pull, firstLine, labelled } = asked;
    const blockers = await ctx.use(ports.tracker.dependencies(issue.number));
    const comments = await ctx.use(ports.tracker.comments(issue.number));
    const isMarker = ({ trusted, body }: TrackerComment): boolean =>
      trusted && firstLineOf(body) === firstLine;
    const marker = comments.find(isMarker);
    const age = marker === undefined ? 0 : ports.clock.now() - Date.parse(marker.createdAt);
    return (
      (marker !== undefined && (labelled.includes(pull) || !(age <= HOUR_MS))) ||
      issue.labels.some((label) => UNSTAGED_EXCLUDED_LABELS.includes(label)) ||
      blockers.some((blocker) => blocker.open) ||
      namesPerson(`${issue.title}\n${issue.body}`) ||
      comments.some((comment) => comment.trusted && !isMarker(comment))
    );
  });
}

function readyForPlan(ports: JobPassPorts, issue: IssueSnapshot): Op<boolean> {
  return op('pr-care-check-work-labels')(async (ctx) => {
    const { config } = ports.setup;
    const start = classifyFrom(config.jobOptions?.['triage']);
    if (start === undefined || Date.parse(issue.createdAt) < start) return true;
    if (config.labelsFile === undefined || !Number.isFinite(Date.parse(issue.createdAt)))
      return false;
    const read = await ctx.use(settle(ports.git.showFile('origin/main', config.labelsFile)));
    if (read.kind !== 'ok') return false;
    const additions = workLabelAdditions(labelCatalog(read.value ?? ''), issue);
    return additions !== 'held' && additions?.length === 0;
  });
}

export function adoptIssue(ports: JobPassPorts, facts: PullFacts): Op<Adopted, JobFault> {
  return op<{ errors: JobFault }>('pr-care-adopt')(async (ctx): Promise<Adopted> => {
    const number = dueIssue(facts);
    if (number === undefined || !(await ctx.use(freshPullStands(ports, facts)))) return 'changed';
    const issue = await ctx.use(ports.tracker.issue(number));
    if (issue.state !== 'open' || hasStage(issue.labels)) return 'changed';
    if (!(await ctx.use(readyForPlan(ports, issue)))) return 'changed';
    const pull = facts.number;
    const firstLine = `ADOPTED PR #${String(pull)}`;
    const labelled = labelledOf(await ctx.use(ports.store.read()));
    if (await ctx.use(isForAPerson(ports, issue, { pull, firstLine, labelled }))) {
      return 'for-a-person';
    }
    if (await ctx.use(staysParked(ports.tracker, issue))) return 'changed';
    await ctx.use(sayOnce(ports, { item: number, firstLine, lines: [WRITTEN_BY] }));
    await ctx.use(ports.tracker.addLabel(number, 'stage:plan'));
    const noted = [...labelled, pull].slice(-LABELLED_MAX);
    await ctx.use(tried(ports.store.write({ version: 1, labelled: noted })));
    const after = await ctx.use(tried(ports.tracker.issue(number)));
    if (after.ok && stageOf(after.value.labels) === undefined) {
      ports.log.event({
        event: 'pr-care-conflict',
        issue: number,
        detail: { labels: [...after.value.labels] },
      });
    }
    return 'adopted';
  });
}
