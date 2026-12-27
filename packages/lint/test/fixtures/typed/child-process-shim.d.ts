declare module 'child_process' {
  export interface SyncOptions {
    readonly cwd?: string;
    readonly signal?: AbortSignal;
  }
  export interface SyncResult {
    readonly status: number | null;
  }
  export interface ChildHandle {
    readonly pid: number | undefined;
  }
  export function spawnSync(command: string, options?: SyncOptions): SyncResult;
  export function execFileSync(file: string, options?: SyncOptions): string;
  export function execSync(command: string, options?: SyncOptions): string;
  export function spawn(command: string, options?: SyncOptions): ChildHandle;
}

declare module 'node:child_process' {
  // eslint-disable-next-line unicorn/prefer-node-protocol -- the shim re-exports the bare module it declares above
  export { execFileSync, execSync, spawn, spawnSync } from 'child_process';
}
