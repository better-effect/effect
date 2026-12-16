import { NamedError, op } from '../../src/index.ts';
import type { Op } from '../../src/index.ts';

export interface User {
  id: string;
  admin: boolean;
}
export interface Db {
  query: (sql: string, args: unknown[], o: { signal: AbortSignal }) => Promise<User[]>;
}
export interface Cache {
  get: (key: string) => string | undefined;
}
export interface Conn {
  query: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
}

export class NotFound extends NamedError('NotFound')<{ id: string }> {}
export class DbError extends NamedError('DbError')<{ cause: unknown }> {}
export class Forbidden extends NamedError('Forbidden') {}

export const loadUser = (id: string): Op<User, NotFound | DbError, { db: Db }> =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('loadUser')(async (ctx) => {
    const rows = await ctx.deps.db.query('select * from users where id=$1', [id], {
      signal: ctx.signal,
    });
    const first = rows[0];
    if (rows.length > 1) return ctx.fail(new DbError({ cause: rows }));
    if (first === undefined) return ctx.fail(new NotFound({ id }));
    return first;
  });

export const adminPage = (
  id: string,
): Op<{ user: User; at: number }, NotFound | DbError | Forbidden, { db: Db }> =>
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>('adminPage')(async (ctx) => {
    const user = await ctx.use(loadUser(id));
    if (!user.admin) return ctx.fail(new Forbidden());
    return { user, at: ctx.now() };
  });

export declare const db: Db;
export declare const cache: Cache;
export declare const signal: AbortSignal;
