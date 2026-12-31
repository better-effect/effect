export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly stopped?: 'timeout';
}

export interface ExecOptions {
  readonly maxBuffer?: number;
  readonly signal?: AbortSignal;
  readonly timeout?: number;
}

export interface Exec {
  run: (
    command: string,
    args: readonly string[],
    cwd: string,
    options?: ExecOptions,
  ) => Promise<ExecResult>;
}

export interface Fs {
  readText: (path: string) => Promise<string>;
  writeText: (path: string, content: string) => Promise<void>;
  exists: (path: string) => Promise<boolean>;
  list: (dir: string) => Promise<readonly string[]>;
  rename: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  readonly realpath?: ((path: string) => Promise<string>) | undefined;
  readonly createText?: ((path: string, content: string) => Promise<void>) | undefined;
  readonly createTextLike?:
    | ((path: string, content: string, model: string) => Promise<boolean>)
    | undefined;
  readonly entryExists?: ((path: string) => Promise<boolean>) | undefined;
  readonly link?: ((target: string, path: string) => Promise<void>) | undefined;
  readonly createDir?: ((path: string) => Promise<boolean>) | undefined;
}

export interface Git {
  isClean: (cwd: string, options?: { readonly signal?: AbortSignal }) => Promise<boolean>;
  headSha: (cwd: string, options?: { readonly signal?: AbortSignal }) => Promise<string>;
}

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly cwd: string;
  readonly exec: Exec;
  readonly fs: Fs;
  readonly git: Git;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly interactive?: boolean;
  readonly ask?: (question: string) => Promise<string>;
}

export type Ports = Pick<Io, 'exec' | 'fs' | 'git' | 'env'>;
