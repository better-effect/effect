export interface EventSeed {
  readonly at: string;
  readonly event: string;
  readonly slot?: string;
  readonly runId?: string;
  readonly state?: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

export function lineOf(seed: EventSeed): string {
  return JSON.stringify({ ...seed, detail: seed.detail ?? {} });
}

export function endLine(input: {
  readonly run: string;
  readonly at: string;
  readonly outcome?: string;
  readonly cause?: string | null;
  readonly extra?: Readonly<Record<string, unknown>>;
}): string {
  return lineOf({
    at: input.at,
    event: 'run-ended',
    slot: input.run.split('/').pop()?.split('@')[0] ?? '',
    runId: input.run,
    detail: {
      outcome: input.outcome ?? 'handed-off',
      cause: input.cause ?? null,
      at: input.at,
      ...input.extra,
    },
  });
}
