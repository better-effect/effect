import type { Template } from '../generate.ts';

/** `src/migrated/log.ts`: the logger interface migrated code logs through, and a console implementation. */
export const logTemplate: Template = Object.freeze<Template>({
  path: 'src/migrated/log.ts',
  text: () =>
    [
      'export type LogFields = Readonly<Record<string, unknown>>;',
      '',
      '/** Leveled logger with attributes that every line carries. */',
      'export interface MigratedLogger {',
      '  debug(message: string, fields?: LogFields): void;',
      '  info(message: string, fields?: LogFields): void;',
      '  warn(message: string, fields?: LogFields): void;',
      '  error(message: string, fields?: LogFields): void;',
      '  child(attributes: LogFields): MigratedLogger;',
      '}',
      '',
      "type Level = 'debug' | 'info' | 'warn' | 'error';",
      '',
      '/** Logger over the console; each call passes the message and the merged attributes and fields. */',
      'export function consoleLogger(attributes: LogFields = {}): MigratedLogger {',
      '  const write = (level: Level, message: string, fields: LogFields = {}): void => {',
      '    console[level](message, { ...attributes, ...fields });',
      '  };',
      '  return {',
      "    debug: (message, fields) => { write('debug', message, fields); },",
      "    info: (message, fields) => { write('info', message, fields); },",
      "    warn: (message, fields) => { write('warn', message, fields); },",
      "    error: (message, fields) => { write('error', message, fields); },",
      '    child: (more) => consoleLogger({ ...attributes, ...more }),',
      '  };',
      '}',
      '',
    ].join('\n'),
});
