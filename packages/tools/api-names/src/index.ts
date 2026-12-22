export { ApiNamesUsageError, main, run, USAGE } from './api-names.ts';
export type { Outcome, RunOptions } from './api-names.ts';
export { buildRegister, checkChanges, missingChanges } from './register.ts';
export type { ChangesInput, MissingInput, RegisterInput } from './register.ts';
export { readReportExports } from './model.ts';
export type {
  ChangeFinding,
  ExportRow,
  MappingEntry,
  NameChange,
  Register,
  RemovedRow,
  ReportExports,
} from './model.ts';
