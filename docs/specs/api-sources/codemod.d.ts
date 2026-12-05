// @better-effect/cli: type surface of the engine (was @better-effect/codemod; folded into the CLI by DL-31, 29 Nov 2026 evening).
// Commands: init, upgrade, eject, and the pre-flight `check` (DL-49, pass 4). The Effect -> better-effect migration is `upgrade`. Node >= 24 (DL-36). MIT (DL-38).
// Pass 4, 30 Nov 2026: `check` + its report; `init` detects the repo layout (DL-43), writes the shared policies module (DL-42),
// the platform shim import (DL-62) and the React edge (DL-45).
// Erasable syntax only. Self-contained (no import of ts-morph types): the project handle is opaque.
// Spec: phase2/api/codemod.md. Decisions: DL-31 (CLI), DL-24 (automatic, never asks), DL-35 / QG-03.4 (incremental bridge),
// DL-05 (airlock recipes instead of packages that depend on a library), DL-30 (umbrella package @better-effect/kit), D-60 (the ledger is the
// source of the mapping table). The report, bridge and polish types are specified in full in phase3/migration-automatic.md §4, §5.

/** How much human work a mapping needs. */
export type Classification = "mechanical" | "guided" | "manual";

/**
 * The replacement package of a mapping (the better-effect package that the rewritten code imports from).
 * The six `recipe-*` values name recipe families, not packages (they were spelled `adapter-*` until DL-51 banned the
 * word in our API; `classify.mjs` and its baseline `counts.json` still use the old keys): for such a row the engine
 * generates the matching airlock module into the user's `airlocks/` folder (codemod.md S-codemod-12).
 */
export type TargetPackage =
  | "core"
  | "sync"
  | "wire"
  | "schedule"
  | "cache"
  | "stream"
  | "config"
  | "schema"
  | "otel"
  | "test"
  | "recipe-node"
  | "recipe-http"
  | "recipe-orpc"
  | "recipe-sql"
  | "recipe-ai"
  | "recipe-mcp";

/** Ledger dispositions that carry a concrete replacement and therefore a mapping row. */
export type MappedDisposition = "core" | "package" | "adapter" | "new-in-be";

/** Ledger dispositions the tool handles at import level only (delete, or a native expression). */
export type ImportLevelDisposition = "not-needed" | "platform" | "standard";

/** One row of the generated mapping table (`mappings.json`, built from `ledger/conv-*.jsonl` by the release script). */
export interface Mapping {
  /** Upstream export id as in the ledger, e.g. "packages/effect/Effect#catchTag". */
  readonly id: string;
  /** Ledger reference `batch:line`, e.g. "C08:1123". */
  readonly ref: string;
  readonly kind: string;
  readonly disposition: MappedDisposition | ImportLevelDisposition;
  readonly package: TargetPackage | null;
  readonly classification: Classification;
  /** Replacement snippet from the ledger, our own wording. */
  readonly target: string;
  /** Name of the transform that applies it, or null when the site only gets a TODO comment. */
  readonly transform: TransformName | null;
}

/** The named pattern transforms (see codemod.md section 4). */
export type TransformName =
  | "gen-to-op"
  | "yield-to-use"
  | "pipe-to-calls"
  | "constructors"
  | "catch-family"
  | "tagged-errors"
  | "service-to-deps"
  | "layer-to-wire"
  | "schema-to-zod"
  | "decode-calls"
  | "schedule-to-policy"
  | "fork-to-scope"
  | "resource-to-using"
  | "run-edge"
  | "stream-ops"
  | "sync-primitives"
  | "config-sources"
  | "span-to-traced"
  | "test-to-fake"
  | "delete-import"
  | "native-expression";

/** A site the tool could not rewrite alone. It is written into the code as a TODO comment and into the report. */
export interface TodoSite {
  readonly file: string;
  readonly line: number;
  readonly mappingId: string;
  readonly classification: Exclude<Classification, "mechanical">;
  /** One sentence: what the human has to decide. */
  readonly question: string;
  /** Verified npm picks for a manual row ("Use these instead"), when the row has any. */
  readonly picks: readonly string[];
}

export interface MigrateOptions {
  /** Path of the tsconfig that owns the files. Required: the tool needs the type checker to resolve imports and yield types. */
  readonly tsconfig: string;
  /** Glob(s) relative to the tsconfig, default every file the tsconfig includes. */
  readonly include?: readonly string[];
  /** Only run these transforms; default all. */
  readonly only?: readonly TransformName[];
  /** Stop at guided sites (default) or also rewrite them as best effort and mark them. */
  readonly guided?: "todo" | "best-effort";
  /** Write nothing; only produce the report. */
  readonly dryRun?: boolean;
  /** Where to write the Markdown report; default "be-migration/report.md" under the project root. */
  readonly reportPath?: string;
  /** Major version of the old library in the input. Default "4". "3" uses the alias table (see codemod.md section 8). */
  readonly from?: "3" | "4";
}

export interface FileReport {
  readonly file: string;
  readonly changed: boolean;
  readonly mechanical: number;
  readonly guided: number;
  readonly manual: number;
}

export interface MigrateReport {
  readonly files: readonly FileReport[];
  readonly todos: readonly TodoSite[];
  /** Totals over all files. */
  readonly totals: { readonly mechanical: number; readonly guided: number; readonly manual: number; readonly importsDeleted: number };
  /** True when the rewritten project still has no import from the old library. */
  readonly clean: boolean;
}

/** The three commands of `@better-effect/cli` (DL-31). */
export type CliCommand = "init" | "upgrade" | "eject" | "check";

/**
 * How the repository is laid out (DL-43). `monorepo`: a workspace (Nx, pnpm workspaces, Turborepo, npm or yarn
 * workspaces); the airlocks live in one user-owned workspace library. `single-app`: one package; they live in `airlocks/`.
 */
export type RepoLayout = "monorepo" | "single-app";

/** Which edge `init` sets up for React (DL-45): the fetch function of TanStack Query when it is installed, else the hook recipe. */
export type ReactEdge = "tanstack-query" | "hook-recipe";

/** Platforms that need `import '@better-effect/core/shim'` (DL-62; runtime matrix). */
export type ShimTarget = "fastly-compute" | "akamai-edgeworkers";

/** AI harnesses the CLI knows how to detect and launch headless. Any other name is passed through as a binary name. */
export type HarnessName = "claude-code" | "codex" | "cursor" | "gemini" | (string & {});

/** Options of `init`. */
export interface InitOptions {
  /** Project root. Default: the current directory. */
  readonly cwd?: string;
  /** Harness to install agent files for. Default: detected from the agent files and binaries present; none found means none installed. */
  readonly harness?: HarnessName;
  /** Also write the optional dev MCP config of the harness. Default false. */
  readonly devMcp?: boolean;
  /** Skip the package manager step (CI, offline). Default false. */
  readonly noInstall?: boolean;
  /** Repo layout. Default: detected from the workspace files (`nx.json`, `pnpm-workspace.yaml`, `turbo.json`, `workspaces`). */
  readonly layout?: RepoLayout;
  /** Folder of the airlock modules. Default: the workspace library for a monorepo, `airlocks/` for a single app (DL-43). */
  readonly airlockDir?: string;
  /** File of the shared retry policies that every airlock imports. Default: `policies.ts` next to the airlocks (DL-42). */
  readonly policiesFile?: string;
  /** Platform that needs the shim import. Default: detected (Fastly, Akamai), else none (DL-62). */
  readonly shim?: ShimTarget | false;
  /** React edge. Default: detected from the installed packages; ignored when `react` is not a dependency (DL-45). */
  readonly react?: ReactEdge | false;
}

/** What `init` did. Idempotent: a second run reports everything as already present. */
export interface InitReport {
  /** Packages added to `package.json` (`@better-effect/kit`, `@better-effect/lint`, `@better-effect/cli`). */
  readonly installed: readonly string[];
  /** The linter config file the preset was added to, or undefined when no linter was found. */
  readonly lintConfig: string | undefined;
  /** Agent files written (AGENTS.md or CLAUDE.md, skills, MCP config). */
  readonly agentFiles: readonly string[];
  /** Airlock modules generated for libraries found in `package.json`: recipe id and file. */
  readonly airlocks: readonly { readonly recipe: string; readonly file: string }[];
  /** Libraries for which an airlock already existed (nothing generated; duplicates are an error of the check). */
  readonly existingAirlocks: readonly string[];
  /** The layout that was detected or given, and the folder the airlocks were generated into (DL-43). */
  readonly layout: RepoLayout;
  readonly airlockDir: string;
  /** The shared policies module (DL-42): its path, and whether this run created it. */
  readonly policies: { readonly file: string; readonly created: boolean };
  /** The entry file that received `import '@better-effect/core/shim'`, or undefined when the platform needs none (DL-62). */
  readonly shimImportedIn: string | undefined;
  /** The React edge that was set up, or undefined when the project does not use React (DL-45). */
  readonly react: ReactEdge | undefined;
}

/** Options of `check`, the pre-flight command `better-effect check` (DL-49). */
export interface CheckOptions {
  /** Project root. Default: the current directory. */
  readonly cwd?: string;
  /** Agent mode: report one batch of findings and the number left. Default false. */
  readonly agent?: boolean;
  /** Batch size of agent mode. Default `CHECK_DEFAULTS.agentBatchSize` of `@better-effect/lint` (10). */
  readonly batchSize?: number;
  /** Lint preset. Default `recommended`, or `migrate-from-effect` while `be-migration/progress.json` shows an open migration. */
  readonly preset?: "recommended" | "all" | "strict" | "migrate-from-effect";
}

/** One finding of `check`. `fix` is the rule's fix message (DL-49: never empty). */
export interface CheckFinding {
  readonly rule: string;
  readonly severity: "error" | "warn";
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly fix: string;
}

/** What `check` found. In agent mode `findings` holds one batch; `total` and `left` count all of them. */
export interface CheckReport {
  readonly findings: readonly CheckFinding[];
  readonly total: number;
  readonly left: number;
  /** 0 when `total` is 0, else 1. */
  readonly exitCode: 0 | 1;
}

/** The temporary bridge between migrated files and files that still use the old library (QG-03.4; codemod.md S-codemod-10). */
export interface BridgeOptions {
  /** Generated bridge module, relative to the project root. Default "src/migrated/effect-bridge.ts". */
  readonly file?: string;
}

/** The harness polish loop (DL-31; codemod.md S-codemod-11). Off unless `harness` is given. */
export interface PolishOptions {
  /** The user's own harness, launched headless with a versioned prompt file. */
  readonly harness: HarnessName;
  /** Upper bound of rounds. Default 5 (a named default). The loop also stops when a round does not lower the number of findings. */
  readonly maxRounds?: number;
}

/** One stage of `upgrade`; without it the whole pipeline runs. */
export type UpgradeStage = "plan" | "migrate" | "check" | "bench" | "report";

/** Options of `upgrade`. */
export interface UpgradeOptions extends Omit<MigrateOptions, "only" | "guided" | "dryRun" | "from"> {
  /** What to upgrade from: the old library's major, or a better-effect version for our own version codemods (QG-06). Default "effect@4". */
  readonly from?: "effect@3" | "effect@4" | (string & {});
  /** Incremental run: only files matching the glob are migrated; the bridge is generated or updated. */
  readonly only?: string;
  readonly stage?: UpgradeStage;
  /** With `stage: "check"`: pass while un-migrated files remain, as long as the bridge is the only module importing both worlds. */
  readonly incremental?: boolean;
  readonly bridge?: BridgeOptions;
  readonly polish?: PolishOptions;
}

/** Per-file state of an incremental migration. */
export type FileState = "effect" | "mixed" | "migrated";

/** What `upgrade` did. `exitCode` is what the CLI exits with (codes: migration-automatic.md §8.3). */
export interface UpgradeReport {
  readonly exitCode: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** The deterministic pass. Reproducible: same input, same output. */
  readonly deterministic: MigrateReport;
  /** Files the engine generated: airlocks, deps wiring, and the bridge during an incremental run. */
  readonly generated: readonly string[];
  /** Progress of an incremental migration; `done` is true when no file is "effect" or "mixed" and the bridge is deleted. */
  readonly progress: { readonly files: readonly { readonly file: string; readonly state: FileState }[]; readonly bridgeCallSites: number; readonly done: boolean };
  /** The polish loop, when it ran: findings before each round and after the last, fences, and the harness that produced the second diff. */
  readonly polish?: { readonly harness: HarnessName; readonly rounds: readonly number[]; readonly remaining: number; readonly fencesPassed: boolean; readonly reverted: boolean };
}

/** Options of `eject` (QG-04). Its transforms are specified later (codemod.md Q-API-codemod-06). */
export interface EjectOptions {
  readonly tsconfig: string;
  readonly include?: readonly string[];
  /** Write nothing; only report what would change. */
  readonly plan?: boolean;
}

/** What `eject` did. `clean` is true when no `@better-effect/*` import remains. */
export interface EjectReport {
  readonly files: readonly { readonly file: string; readonly changed: boolean }[];
  readonly clean: boolean;
}

/** `be init`: project set-up (kit, lint preset, agent files, airlocks for detected libraries). */
export declare function init(options?: InitOptions): Promise<InitReport>;

/** `better-effect check`: the pre-flight command (DL-49). Never throws for a finding; it reports it. */
export declare function check(options?: CheckOptions): Promise<CheckReport>;

/** `be upgrade`: deterministic engine first, optional harness polish loop, then the before/after harness and the report. Never asks. */
export declare function upgrade(options: UpgradeOptions): Promise<UpgradeReport>;

/** `be eject`: better-effect back to plain async functions and `Result`. */
export declare function eject(options: EjectOptions): Promise<EjectReport>;

/** Run the deterministic engine pass over a project. Never throws for a site it cannot handle; it reports it. */
export declare function migrate(options: MigrateOptions): Promise<MigrateReport>;

/** The mapping table shipped with this version. */
export declare const mappings: readonly Mapping[];

/** Counts by package and class, as printed in codemod.md section 5. */
export declare function summarise(
  table: readonly Mapping[],
): { readonly [pkg: string]: { readonly rows: number; readonly mechanical: number; readonly guided: number; readonly manual: number } };
