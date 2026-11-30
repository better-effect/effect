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
}
