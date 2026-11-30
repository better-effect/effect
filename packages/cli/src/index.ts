// Public entry of cli. Named re-exports only (no wildcard re-exports).
export { COMMANDS, USAGE, main } from './main.ts';
export { EXIT_PRIORITY, ExitCode } from './exit-codes.ts';
export { nodeClock, nodeExec, nodeFs, nodeGit, nodeIo } from './node-ports.ts';
export type { Clock, Exec, ExecResult, Fs, Git, Io } from './ports.ts';
