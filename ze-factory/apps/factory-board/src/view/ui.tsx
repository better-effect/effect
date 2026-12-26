import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';
import { getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { countdownText, durationText } from '../model/texts.ts';

export { countdownText, digits, dayTime, durationText, hhmm, hhmmss } from '../model/texts.ts';

const GITHUB_ORIGIN = 'https://github.com/';
const UNKNOWN = 'unknown';

export function list(nodes: readonly ReactNode[], separator = ''): ReactNode {
  const visible = nodes.filter((n) => n !== '' && n != null && n !== false);
  return visible.length > 0
    ? visible.map((n, i) => (
        <Fragment key={i}>
          {i > 0 ? separator : ''}
          {n}
        </Fragment>
      ))
    : '';
}
export function anchor(url: string, content: ReactNode, id?: string): ReactNode {
  return url.startsWith(GITHUB_ORIGIN) ? (
    <a id={id} href={url} target="_blank" rel="noopener noreferrer">
      {content}
    </a>
  ) : (
    <a id={id} href="#">
      {content}
    </a>
  );
}
export function link(url: string, text: string, id?: string): ReactNode {
  return anchor(url, text, id);
}
type Cells = readonly ReactNode[];
export function bodyRow(cells: Cells, run?: string): ReactNode {
  return (
    <tr data-run={run}>
      {cells.map((c, i) => (
        <td key={i}>{c}</td>
      ))}
    </tr>
  );
}
export function tableOf(headers: Cells, body: ReactNode): ReactNode {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
interface DataTableProps {
  readonly headers: Cells;
  readonly rows: readonly Cells[];
}
const DataTable = ({ headers, rows }: DataTableProps): ReactNode => {
  const columns = useMemo(
    () =>
      Array.from({ length: headers.length }, (_, i) => ({
        id: String(i),
        accessorFn: (row: Cells): ReactNode => row[i],
      })),
    [headers.length],
  );
  const model = useReactTable({
    data: [...rows],
    columns,
    getCoreRowModel: getCoreRowModel(),
    autoResetAll: false,
  });
  return tableOf(
    headers,
    model.getRowModel().rows.map((r) => (
      <tr key={r.id}>
        {r.getVisibleCells().map((c) => (
          <td key={c.id}>{c.getValue<ReactNode>()}</td>
        ))}
      </tr>
    )),
  );
};
export function table(headers: Cells, rows: readonly Cells[]): ReactNode {
  return <DataTable headers={headers} rows={rows} />;
}
export function ageText(sinceMs: number, now: number): string {
  return durationText(now - sinceMs);
}

export function sinceAt(time: number, now: number): ReactNode {
  return Number.isFinite(time) ? <span data-since={time}>{ageText(time, now)}</span> : UNKNOWN;
}
export function untilAt(time: number, now: number): ReactNode {
  return Number.isFinite(time) ? (
    <span data-until={time}>{countdownText(time, now)}</span>
  ) : (
    UNKNOWN
  );
}
export function clip(text: string): ReactNode {
  return (
    <span className="clip" title={text}>
      {text}
    </span>
  );
}
export function elementKey(text: string): string {
  return text.replaceAll(/[^A-Za-z0-9_-]/gu, '_');
}

export function uniqueKey(text: string): string {
  return text.replaceAll(
    /[^A-Za-z0-9-]/gu,
    (char) => `_${(char.codePointAt(0) ?? 0).toString(16)}_`,
  );
}
