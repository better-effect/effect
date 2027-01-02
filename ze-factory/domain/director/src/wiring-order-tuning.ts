import { DEFAULT_WIP_PUSH } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import type { PrepareContext } from '@better-effect/zf-work-order';
import type { WiringContext } from './loop-context.ts';
import { tuningOf } from './wiring-tuning.ts';

export type OrderTimes = Pick<
  PrepareContext,
  'measureMs' | 'limits' | 'prepare' | 'snapshotRetry' | 'questionRows'
>;

export function orderTimesOf(c: WiringContext): OrderTimes {
  const tuning = tuningOf(c);
  return {
    measureMs: tuning.measureMs,
    limits: tuning.rounds,
    prepare: tuning.prepare,
    snapshotRetry: { budgets: c.knowledge.limits.retry, wait: tuning.waitOf },
    questionRows: c.memory.questionRows,
  };
}

export type OrderConfig = Pick<
  PrepareContext,
  | 'roomPrepareStages'
  | 'frozenPaths'
  | 'labelsFile'
  | 'planBase'
  | 'orderSpeed'
  | 'sessionCheckCommand'
  | 'topModels'
  | 'mergeInRun'
  | 'commitAllow'
  | 'publicEntries'
>;

export function wipPushOf(config: Pick<DirectorConfig, 'wipPush'>): boolean {
  return config.wipPush ?? DEFAULT_WIP_PUSH;
}

export function orderConfigOf(c: Pick<WiringContext, 'plan'>): OrderConfig {
  const { config, vendorPolicy } = c.plan;
  return {
    roomPrepareStages: config.roomPrepareStages,
    frozenPaths: config.frozenPaths,
    labelsFile: config.labelsFile,
    planBase: config.planBase,
    ...(config.faults?.mergeMainInRun === true ? { mergeInRun: true } : {}),
    ...(config.decide.numberQuestions === true ? { numberQuestions: true } : {}),
    ...(config.orderSpeed === undefined ? {} : { orderSpeed: config.orderSpeed }),
    ...(config.sessionChecks?.enabled === true
      ? { sessionCheckCommand: config.sessionChecks.command }
      : {}),
    ...(config.publicEntries === undefined ? {} : { publicEntries: config.publicEntries }),
    ...(config.commitAllow === undefined ? {} : { commitAllow: config.commitAllow }),
    ...(vendorPolicy.topModels === undefined ? {} : { topModels: vendorPolicy.topModels }),
  };
}
