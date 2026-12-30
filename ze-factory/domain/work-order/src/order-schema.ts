import {
  INDEPENDENCE_LEVELS,
  WORK_STATE_NAMES,
  checkSchema,
  choice,
  flag,
  listOf,
  only,
  orNull,
  orNullRecord,
  record,
  schemaOf,
  text,
  whole,
} from '@better-effect/zf-model';
import type { JobResult, WorkOrder } from '@better-effect/zf-model';

const NEWEST_MARKER = Object.freeze(
  orNullRecord({
    key: text(),
    firstLine: text(),
    url: text(),
    createdAt: text(),
    on: choice(['issue', 'pr']),
  }),
);

const FACTS = Object.freeze(
  record({
    stageLabel: text(),
    newestMarker: NEWEST_MARKER,
    mergeState: orNull('string'),
    failedChecks: listOf(text()),
    runningChecks: whole(),
    frozenSha: orNull('string'),
    independence: choice([...INDEPENDENCE_LEVELS, null]),
    blockers: listOf(record({ number: whole(), decision: flag() })),
    continues: orNullRecord({ runId: text(), step: text(), head: text() }),
  }),
);

export const WORK_ORDER_SCHEMA = Object.freeze(
  schemaOf(
    record(
      {
        version: only(1),
        runId: text(),
        agentId: text(),
        model: text(),
        vendor: text(),
        repository: text(),
        mainClone: text(),
        mainSha: text(),
        originMain: text(),
        pack: listOf(record({ path: text(), digest: text() })),
        pointers: listOf(
          record(
            {
              path: text(),
              from: choice(['diff', 'issue']),
              ranges: listOf(text()),
              spec: text(),
              note: text(),
            },
            ['spec', 'note'],
          ),
        ),
        markerRows: listOf(record({ key: text(), text: text() })),
        attributesPlanned: flag(),
        plannedFiles: listOf(text()),
        redFiles: listOf(text()),
        issue: record({ number: whole(), title: text(), url: text() }),
        state: choice(WORK_STATE_NAMES),
        round: orNull('integer'),
        pull: orNullRecord({ number: whole(), branch: text(), headSha: text(), draft: flag() }),
        worktree: record(
          {
            path: text(),
            branch: orNull('string'),
            detached: flag(),
            baseSha: text(),
            behindMain: whole(),
            mergedMain: text(),
            mainConflicts: listOf(text()),
          },
          ['behindMain', 'mergedMain', 'mainConflicts'],
          true,
        ),
        runDir: text(),
        resultFile: text(),
        resultSchema: text(),
        entry: record({
          kind: choice(['responsibility', 'route', 'task']),
          path: text(),
          line: text(),
        }),
        facts: FACTS,
        inputs: listOf(
          record({ name: text(), path: text(), what: text(), bytes: whole() }, ['bytes']),
        ),
        allowedEffects: listOf(text()),
        limits: record({ inputRounds: whole(), gateRounds: whole() }),
        rules: listOf(text()),
        workflow: record({ name: text(), expedited: flag() }),
      },
      [
        'workflow',
        'originMain',
        'markerRows',
        'pack',
        'pointers',
        'attributesPlanned',
        'plannedFiles',
        'redFiles',
      ],
    ),
  ),
);

export const JOB_RESULT_SCHEMA = Object.freeze(
  schemaOf(
    record({
      version: only(1),
      runId: text(),
      outcome: choice(['completed', 'failed']),
      summary: text(),
      note: text(),
    }),
  ),
);

export function workOrderProblems(value: unknown): readonly string[] {
  return checkSchema(WORK_ORDER_SCHEMA, value);
}

export function jobResultProblems(value: unknown): readonly string[] {
  return checkSchema(JOB_RESULT_SCHEMA, value);
}

export function isWorkOrder(value: unknown): value is WorkOrder {
  return workOrderProblems(value).length === 0;
}

export function isJobResult(value: unknown): value is JobResult {
  return jobResultProblems(value).length === 0;
}
