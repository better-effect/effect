// Ports: every side effect of the CLI goes through one of these interfaces.
export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Exec {
  run(command: string, args: readonly string[], cwd: string): Promise<ExecResult>;
}

export interface Fs {
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  list(dir: string): Promise<readonly string[]>;
  /** Atomic replace: the target is either the old or the new content, never a mix. */
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Resolves symlinks; optional so a port without it keeps the plain path. */
  readonly realpath?: ((path: string) => Promise<string>) | undefined;
  readonly createText?: ((path: string, content: string) => Promise<void>) | undefined;
  readonly entryExists?: ((path: string) => Promise<boolean>) | undefined;
  readonly link?: ((target: string, path: string) => Promise<void>) | undefined;
  readonly createDir?: ((path: string) => Promise<boolean>) | undefined;
}

export interface Git {
  isClean(cwd: string): Promise<boolean>;
  headSha(cwd: string): Promise<string>;
}

export interface Clock {
  nowMs(): number;
}

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly cwd: string;
  readonly exec: Exec;
  readonly fs: Fs;
  readonly git: Git;
  readonly clock: Clock;
  readonly interactive?: boolean;
  readonly ask?: (question: string) => Promise<string>;
}

/** The side-effect ports a pipeline stage may use (everything of `Io` except the output channels). */
export type Ports = Pick<Io, 'exec' | 'fs' | 'git' | 'clock'>;
