export interface Condition {
  readonly field: string;
  readonly equals?: string | number;
  readonly contains?: string;
  readonly oneOf?: readonly string[];
}

export interface Subscription {
  readonly channel: 'status' | 'runners';
  readonly provider: 'github';
  readonly repository: string;
  readonly event: string;
  readonly blueprint: string;
  readonly filter: readonly Condition[];
  readonly inputMapping: Readonly<Record<string, { readonly from: string }>>;
}

export const LINE_BLUEPRINT = 'better-effect/event-line';
export const SWEEP_LOG = 3050;
export const RUNNER_WORD = 'CONTRIBUTE';
export const STAGE_LABELS: readonly string[] = Object.freeze([
  'stage:plan',
  'stage:plan-review',
  'stage:red',
  'stage:red-review',
  'stage:green',
  'stage:code-review',
  'stage:merge',
  'stage:approval',
  'stage:decide',
]);

function line(
  channel: Subscription['channel'],
  repository: string,
  event: string,
  filter: readonly Condition[],
): Subscription {
  return {
    channel,
    provider: 'github',
    repository,
    event,
    blueprint: LINE_BLUEPRINT,
    filter,
    inputMapping: {
      repository: { from: 'repository' },
      number: { from: 'number' },
      title: { from: 'title' },
      url: { from: 'url' },
    },
  };
}

export function subscriptionsOf(repository: string): readonly Subscription[] {
  return [
    line('status', repository, 'issues.labeled', [{ field: 'label', oneOf: STAGE_LABELS }]),
    line('status', repository, 'pull_request.opened', []),
    line('status', repository, 'pull_request.closed', []),
    line('runners', repository, 'issue_comment.created', [
      { field: 'number', equals: SWEEP_LOG },
      { field: 'body', contains: RUNNER_WORD },
    ]),
  ];
}

export function channelPlan(repository: string, blueprint: unknown): string {
  const plan = { blueprint: blueprint ?? null, subscriptions: subscriptionsOf(repository) };
  return `${JSON.stringify(plan, null, 2)}\n`;
}
