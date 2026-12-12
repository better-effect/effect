export { readProcessDocs } from './files.ts';
export {
  AGENTS,
  checkProcessDocs,
  cyclesOf,
  responsibilityProblems,
  switchProblems,
  taskProblems,
} from './model.ts';
export type { Check, ProcessDocs } from './model.ts';
export {
  EXIT_PASS,
  EXIT_PROBLEMS,
  EXIT_USAGE,
  LINE_PREFIX,
  main,
  run,
  USAGE,
} from './process-docs.ts';
export type { Outcome } from './process-docs.ts';
