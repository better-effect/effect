/** Import syntax selected when the CLI generates a project file.
 * @see https://better-effect.dev/api/cli/ImportStyle
 */
export type ImportStyle = 'packages' | 'kit';

/** File extension used in generated import specifiers.
 * @see https://better-effect.dev/api/cli/ImportExtension
 */
export type ImportExtension = '.ts' | '.js' | '';

/** A package discovered in the user's workspace.
 * @see https://better-effect.dev/api/cli/WorkspacePackage
 */
export interface WorkspacePackage {
  readonly folder: string;
  readonly name: string | undefined;
  readonly isApp: boolean;
}

/** The folder and import strategy selected for generated airlocks.
 * @see https://better-effect.dev/api/cli/AirlockPlacement
 */
export type AirlockPlacement =
  | {
      readonly kind: 'app-folder';
      readonly folder: string;
      readonly moduleFolder: string;
      readonly policiesFile: string;
      readonly evidence: string;
    }
  | {
      readonly kind: 'library';
      readonly folder: string;
      readonly moduleFolder: string;
      readonly policiesFile: string;
      readonly evidence: string;
      readonly name: string | undefined;
      readonly isLinked: boolean;
      readonly packages: readonly WorkspacePackage[];
    };

/** Project inputs and resolved settings used by the CLI.
 * @see https://better-effect.dev/api/cli/ProjectInfo
 */
export interface ProjectInfo {
  readonly cwd: string;
  readonly tsconfig: string;
  readonly packageJson: Readonly<Record<string, unknown>>;
  readonly bundlerEntries: readonly string[];
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
  readonly airlocks: AirlockPlacement;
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
  | 'airlocks/lambda.ts'
  | 'airlocks/main.ts'
  | 'airlocks/http.ts'
  | 'airlocks/sql-failures.ts'
  | 'airlocks/pg.ts'
  | 'airlocks/mysql.ts'
  | 'airlocks/sqlite.ts'
  | 'airlocks/kysely.ts'
  | 'airlocks/drizzle.ts'
  | 'airlocks/fs.ts';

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
