import type { DirectorConfig } from '@better-effect/zf-model';
import { JOBS } from '@better-effect/zf-registry';
import type { KnownKeys } from './cli-config-known-keys.ts';
import {
  CPU_TARGET,
  ROOT_SECTIONS,
  SHORT_BY_CORES,
  STALL,
  STARTS,
  UNBLOCK,
} from './cli-config-sections.ts';

type KnownKeyEntry =
  | 'own-reader'
  | 'value'
  | { readonly each: Readonly<Record<string, KnownKeyEntry>> }
  | { readonly keys: Readonly<Record<string, KnownKeyEntry>> };
export type KeyTable = Readonly<Record<string, KnownKeyEntry>>;

export function knownKeys(): KeyTable {
  return {
    breakers: {
      keys: {
        environmentFailures: {
          keys: { count: 'value', windowMinutes: 'value', scaleWithWorkers: 'value' },
        },
        gateFaultsInRow: 'value',
        coreDownSeconds: 'value',
        holdBaseSeconds: 'value',
        holdMaxMinutes: 'value',
        vendorBaseMinutes: 'value',
        vendorMaxMinutes: 'value',
        vendorAgentErrorSlots: 'value',
        vendorAgentErrorWindowMinutes: 'value',
        slotParkBaseMinutes: 'value',
        slotParkMaxHours: 'value',
        jobParkBaseMinutes: 'value',
        holdEscalateHours: 'value',
        probeQuietMinutes: 'value',
      },
    },
    retention: {
      keys: {
        runFolderDays: 'value',
        failedRunFolderDays: 'value',
        scratchKeepDays: 'value',
        eventsRotateMb: 'value',
        eventsKeep: 'value',
      },
    },
    disk: { keys: { minFreeGb: 'value' } },
    git: {
      keys: { callSeconds: 'value', fetchSeconds: 'value', pushMinutes: 'value', direct: 'value' },
    },
    gates: { each: { limitMinutes: 'value', hangMinutes: 'value' } },
    sessions: {
      keys: {
        notReadySeconds: 'value',
        startSeconds: 'value',
        startTries: 'value',
        endRounds: 'value',
        submitTries: 'value',
        submitWaitSeconds: 'value',
      },
    },
    tracker: { keys: { callSeconds: 'value', rereadLeftBlockers: 'value' } },
    measureMinutes: 'value',
    base: {
      keys: {
        follow: 'value',
        maxLagHours: 'value',
        installOnMove: 'value',
        selfUpdateStop: 'value',
        selfUpdateWaitMinutes: 'value',
        selfUpdateDrainMinutes: 'value',
        selfUpdateQuietMinutes: 'value',
        selfUpdateMaxWaitMinutes: 'value',
        hotReloadConfig: 'value',
        hotReload: 'value',
        hotReloadTeam: 'value',
        hotReloadWaitMinutes: 'value',
      },
    },
    modelsFile: 'value',
    labelsFile: 'value',
    repositoryFile: 'value',
    workOrderTask: 'value',
    telemetryCheck: 'value',
    telemetrySetup: 'value',
    telemetryDoc: 'value',
    processFolder: 'value',
    processEntry: 'value',
    jobsFolder: 'value',
    worktreesFolder: 'value',
    scratchFolder: 'value',
    earlierScratchFolders: 'value',
    nxCacheFolder: 'value',
    builtFiles: 'value',
    limitsFile: 'value',
    markersFile: 'value',
    transitionFiles: 'value',
    routeFiles: 'value',
    inputsBeforeExecutionFile: 'value',
    roundNumberFile: 'value',
    otelReport: 'value',
    workerReport: 'value',
    redScope: 'value',
    cleanRoom: 'value',
    attemptsFolder: 'value',
    questionQueue: 'value',
    jobTasks: {
      keys: Object.fromEntries(
        JOBS.filter((job) => job.model !== undefined).map(({ name }) => [name, 'value' as const]),
      ),
    },
    jobRights: 'own-reader',
    jobOptions: 'own-reader',
    selfPaths: 'value',
    harnesses: 'value',
    healMainClone: 'value',
    sandboxWorkOrders: 'value',
    permissionPrompts: { keys: { graceSeconds: 'value' } },
    decide: {
      keys: {
        excludedModels: 'value',
        questionsToQuorum: 'value',
        unstaffedMinutes: 'value',
        quorum: 'value',
        checkAsker: 'value',
        checkQuestions: 'value',
        numberQuestions: 'value',
      },
    },
    ...ROOT_SECTIONS,
    heavyQueue: {
      keys: {
        ...ROOT_SECTIONS.heavyQueue.keys,
        shortByCores: { keys: SHORT_BY_CORES.keys },
        cpuTarget: { keys: CPU_TARGET.keys },
      },
    },
    orderSpeed: {
      keys: {
        ...ROOT_SECTIONS.orderSpeed.keys,
        prepareSteps: 'own-reader',
      },
    },
    claims: { keys: { refsBy: 'value', createBy: 'value' } },
    github: {
      keys: {
        host: 'value',
        user: 'value',
        tokenEnv: 'value',
        client: 'value',
        writes: 'value',
        itemReads: 'value',
        questionScan: 'value',
        app: {
          keys: {
            appId: 'value',
            installationId: 'value',
            privateKeyFile: 'value',
            privateKeyEnv: 'value',
          },
        },
        actsFor: 'own-reader',
      },
    },
    ...STARTS.keys,
    otel: {
      keys: {
        enabled: 'value',
        endpoint: 'value',
        serviceName: 'value',
        sample: 'value',
        minSpanMs: 'value',
        maxSpansPerSecond: 'value',
        removeFilesAfterDays: 'value',
      },
    },
    stateFile: { keys: { offLoop: 'value' } },
    stall: { keys: { ...STALL.keys, unblock: { keys: UNBLOCK.keys } } },
    trustedLogins: 'value',
    wipPush: 'value',
    preflight: 'value',
    planBase: 'value',
    closedFolders: 'value',
    publicEntries: 'value',
    roomPrepareStages: 'value',
    frozenPaths: 'value',
    localGates: 'own-reader',
    gateExecutor: {
      keys: {
        kind: 'value',
        ciGates: 'value',
        workflow: 'value',
        reuseWorkflows: 'value',
        startSeconds: 'value',
        limitMinutes: 'value',
        pollSeconds: 'value',
        readPriority: 'value',
        shareReads: 'value',
        startNeedsJob: 'value',
        cancelLostRuns: 'value',
        backOffMinutes: 'value',
        maxLocalWaitSeconds: 'value',
        alwaysCi: 'value',
      },
    },
    toolStarts: {
      keys: {
        directNx: 'value',
        directTargets: 'value',
        installFiles: 'value',
        nxFile: 'value',
        worker: {
          keys: { most: 'value', idleSeconds: 'value', maxJobs: 'value', maxMemoryMb: 'value' },
        },
      },
    },
    requestExecutor: {
      keys: {
        kind: 'value',
        workflow: 'value',
        maxRuns: 'value',
        startSeconds: 'value',
        limitMinutes: 'value',
        pollSeconds: 'value',
      },
    },
    generators: {
      each: { when: 'value', repairs: 'value', writes: 'value', command: 'value' },
    },
    gateReuse: { keys: { key: 'value', ignores: 'own-reader' } },
    codeReview: { keys: { redChecks: 'value' } },
    redCaseJudge: { keys: { sharedIds: 'value' } },
    gateLanes: 'value',
    commitAllow: 'own-reader',
    chatBridge: 'own-reader',
  } satisfies KnownKeys<DirectorConfig> & { readonly chatBridge: 'own-reader' };
}
