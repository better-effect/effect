export type ImportStyle = 'packages' | 'kit';

export type ImportExtension = '.ts' | '.js' | '';

export interface ProjectInfo {
  readonly cwd: string;
  readonly tsconfig: string;
  readonly packageJSON: Readonly<Record<string, unknown>>;
  readonly bundlerEntries: readonly string[];
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

export interface SiteDraft {
  readonly rule: string;
  readonly messageID: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly key: string | undefined;
  readonly message: string;
}

export interface IdempotentMark {
  readonly file: string;
  readonly line: number;
  readonly op: string;
  readonly oldRetry: string;
}

export type GeneratedModuleId =
  | 'airlocks/unknown.ts'
  | 'src/migrated/flip.ts'
  | 'src/migrated/duration.ts'
  | 'src/migrated/log.ts'
  | 'src/migrated/hash-ring.ts'
  | 'src/migrated/sse.ts'
  | 'src/migrated/event-log.ts'
  | 'src/migrated/bun-sqlite.ts'
  | 'src/migrated/pool.ts'
  | 'src/migrated/entity-registry.ts'
  | 'airlocks/lambda.ts'
  | 'airlocks/main.ts'
  | 'airlocks/http.ts'
  | 'src/http-response.ts'
  | 'airlocks/sql-failures.ts'
  | 'airlocks/pg.ts'
  | 'airlocks/mysql.ts'
  | 'airlocks/sqlite.ts'
  | 'airlocks/mssql.ts'
  | 'airlocks/transaction-guard.ts'
  | 'airlocks/kysely.ts'
  | 'airlocks/drizzle.ts'
  | 'airlocks/fs.ts'
  | 'airlocks/policies.ts';

export interface GeneratedFile {
  readonly module: GeneratedModuleId;
  readonly path: string;
  readonly status: 'written' | 'present';
}

export interface ToolingChange {
  readonly kind: 'script-removed' | 'script-changed' | 'script-left' | 'tsconfig-plugin-removed';
  readonly file: string;
  readonly name: string;
  readonly before: string;
  readonly after?: string;
  readonly reason: string;
}

export interface DependencyChange {
  readonly name: string;
  readonly field:
    | 'dependencies'
    | 'devDependencies'
    | 'peerDependencies'
    | 'optionalDependencies'
    | 'overrides'
    | 'pnpm.overrides'
    | 'resolutions';
  readonly action: 'added' | 'removed';
  readonly spec: string;
}

export interface TsDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly code: number;
  readonly message: string;
}

export interface CheckFinding {
  readonly rule: string;
  readonly file: string;
  readonly line?: number;
  readonly message: string;
}

export type CheckPreset = 'migrate-from-effect' | 'strict';

export interface CheckResult {
  readonly findings: readonly CheckFinding[];
  readonly warnings: readonly CheckFinding[];
  readonly notes?: readonly CheckFinding[];
  readonly presets?: readonly CheckPreset[];
  readonly clean: boolean;
  readonly progress: { readonly files: number; readonly filesWithEffect: number };
  readonly exitCode: 0 | 1;
}
