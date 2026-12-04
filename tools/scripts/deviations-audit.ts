export const DEVIATIONS_DIRECTORY = 'docs/architecture/arc42';
export const DEVIATIONS_FILE_PATTERN: RegExp = /^effect-deviations(?:-part\d+)?\.md$/u;
export const DEVIATION_ROW_ID: RegExp = /^DV-\d+$/u;
export const REASON_HEADERS: readonly string[] = ['reason', 'why'];
export const ENFORCED_BY_HEADER = 'enforced by';
export const PLACEHOLDER_CELLS: readonly string[] = ['', '-', '—', '–', '?', 'tbd', 'todo', 'n/a'];

export type DeviationProblem =
  | 'missing-reason'
  | 'missing-enforced-by'
  | 'malformed-row'
  | 'missing-column'
  | 'no-rows';

export interface DeviationFinding {
  readonly file: string;
  readonly line: number;
  readonly row: string;
  readonly problem: DeviationProblem;
  readonly message: string;
}

export interface AuditReport {
  readonly rows: number;
  readonly findings: readonly DeviationFinding[];
}

export interface DeviationsReader {
  readonly listFiles: (directory: string) => readonly string[];
  readonly readFile: (file: string) => string;
}

export const splitRow: (line: string) => readonly string[] = () => {
  throw new Error('not implemented');
};

export const auditText: (text: string, file: string) => AuditReport = () => {
  throw new Error('not implemented');
};

export const audit: (reader: DeviationsReader) => AuditReport = () => {
  throw new Error('not implemented');
};

export const formatFinding: (finding: DeviationFinding) => string = () => {
  throw new Error('not implemented');
};
