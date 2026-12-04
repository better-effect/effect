// Shared data types of the pipeline stages (codemod, generate, compose, deps, repair).

/** How migrated code imports better-effect: one import per package, or the single `kit` package. */
export type ImportStyle = 'packages' | 'kit';

/** Extension written in relative import specifiers of generated and rewritten code. */
export type ImportExtension = '.ts' | '.js' | '';

/** What a stage needs to know about the project being migrated. */
export interface ProjectInfo {
  /** Absolute project root. */
  readonly cwd: string;
  /** Path of the tsconfig, relative to `cwd`. */
  readonly tsconfig: string;
  /** Parsed `package.json` (key order is kept by the stages that rewrite it). */
  readonly packageJson: Readonly<Record<string, unknown>>;
  /** Entries named by the bundler config (for example an rslib `entry` map), relative to `cwd`. */
  readonly bundlerEntries: readonly string[];
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

/** A residual diagnostic of a migrate rule, kept for the report as a site draft (no TODO is ever written to the source). */
export interface SiteDraft {
  /** Rule name without the plugin prefix, for example `migrate-imports`. */
  readonly rule: string;
  readonly messageId: string;
  /** Path relative to the project root, with `/` separators. */
  readonly file: string;
  readonly line: number;
  readonly column: number;
  /** Mapping key: the first back-quoted token of the message (for example the unmapped module name). */
  readonly key: string | undefined;
  readonly message: string;
}

/** One `idempotent(...)` call the codemod wrote around a retried op (SP-17): marked, not proven safe to repeat. */
export interface IdempotentMark {
  /** Path relative to the project root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the written `idempotent(` call in the final file. */
  readonly line: number;
  /** Name of the enclosing op, else of the enclosing binding, else `-`. */
  readonly op: string;
  /** Text of the retry call as it stood before the mark was written; empty when it could not be recovered. */
  readonly oldRetry: string;
}

/** Modules the generate stage can write, relative to the project root. */
export type GeneratedModuleId =
  | 'airlocks/unknown.ts'
  | 'src/migrated/flip.ts'
  | 'src/migrated/duration.ts'
  | 'src/migrated/log.ts'
  | 'airlocks/lambda.ts'
  | 'airlocks/main.ts'
  | 'airlocks/sql-failures.ts'
  | 'airlocks/pg.ts'
  | 'airlocks/mysql.ts'
  | 'airlocks/sqlite.ts';

/** One generated module and what happened to it. */
export interface GeneratedFile {
  readonly module: GeneratedModuleId;
  readonly path: string;
  /** `written` = created from the template; `present` = already there, left untouched. */
  readonly status: 'written' | 'present';
}

/** One edit (or a note) about an Effect tooling package that was removed: a script that called its binary, or a tsconfig plugin entry. */
export interface ToolingChange {
  readonly kind: 'script-removed' | 'script-changed' | 'script-left' | 'tsconfig-plugin-removed';
  /** File the entry lives in, relative to the project root. */
  readonly file: string;
  /** Script name, or plugin name. */
  readonly name: string;
  /** The command before, or the plugin name. */
  readonly before: string;
  /** The command after; only for `script-changed`. */
  readonly after?: string;
  readonly reason: string;
}

/** One edit of `package.json`. */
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
  /** Version or `file:` specifier that was added; the removed one for `removed`. */
  readonly spec: string;
}

/** One TypeScript compiler diagnostic as printed by `tsc --noEmit`. */
export interface TsDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly code: number;
  readonly message: string;
}

/** One problem found by `better-effect check` (shape of migration-automatic section 5.1). */
export interface CheckFinding {
  /** Rule id such as `@better-effect/no-effect-import` or `CK-02`. */
  readonly rule: string;
  /** Path relative to the project root, with `/` separators. */
  readonly file: string;
  readonly line?: number;
  /** What is wrong and how to fix it, in plain words for agents. */
  readonly message: string;
}

/** Outcome of `better-effect check`. */
export interface CheckResult {
  readonly findings: readonly CheckFinding[];
  readonly warnings: readonly CheckFinding[];
  readonly notes?: readonly CheckFinding[];
  /** True when `findings` is empty. */
  readonly clean: boolean;
  /** Per-file progress: source files with Effect left over the files scanned. */
  readonly progress: { readonly files: number; readonly filesWithEffect: number };
  /** 0 clean, 1 findings left. */
  readonly exitCode: 0 | 1;
}
