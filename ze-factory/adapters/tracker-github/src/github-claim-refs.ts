import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { TrackerError } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { ClaimRefReads, ClaimRefsPort } from '@better-effect/zf-ports';
import { ghTools, recovering } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { recordField, textField } from './row-fields.ts';
import { classOf, decodeAll } from './tracker-decode.ts';
import { claimRefWriter } from './claim-refs-by-git.ts';
import type { ByGit, ClaimRefNote, ClaimRefWriter } from './claim-refs-by-git.ts';
import type { GhRoom } from './tracker-run.ts';

export type RemoteRefs = (pattern: string) => Op<readonly string[], GitError>;

export interface ClaimRefsContext extends GhContext {
  readonly remoteRefs: RemoteRefs;
  readonly writer?: ClaimRefWriter;
  readonly room?: GhRoom;
}

export const CLAIM_PATTERN = 'refs/heads/claim/*';
export const QUESTION_PATTERN = 'refs/heads/question/*';

const UNPROCESSABLE = 422;
const REF_EXISTS: Readonly<RegExp> = Object.freeze(/\bReference already exists\b/iu);
const REF_MISSING: Readonly<RegExp> = Object.freeze(/\bReference does not exist\b/iu);

function refOf(ref: string): string {
  return ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
}

function refusedAs<B>(
  said: Readonly<RegExp>,
  value: B,
): (error: TrackerError) => { value: B } | undefined {
  return (error) => {
    const status = error.status ?? UNPROCESSABLE;
    return status === UNPROCESSABLE && said.test(error.message) ? { value } : undefined;
  };
}

function lostRead(error: GitError): TrackerError {
  const found = { code: 1, stdout: '', stderr: `${error.message}\n${error.stderr}` };
  return new TrackerError({
    message: error.message,
    class: classOf(found, false),
    status: undefined,
    write: false,
  });
}

function unclear(ref: string, why: string | undefined): TrackerError {
  return new TrackerError({
    message: `git push ${ref}: ${why ?? 'no answer'}`,
    class: 'ambiguous-write',
    status: undefined,
    write: true,
  });
}

interface RefRow {
  readonly ref: string;
  readonly sha: string;
}

interface Write<A> {
  readonly op: ClaimRefNote['op'];
  readonly ref: string;
  readonly args: readonly string[];
  readonly createsAfter: number | undefined;
  readonly byGit: () => Op<ByGit<A | 'moved'>>;
  readonly byAPI: () => Op<A, TrackerError>;
  readonly settled: (answer: A | 'moved') => A;
}

function writeOf<A extends string>(
  writer: ClaimRefWriter,
  room: GhRoom | undefined,
  write: Write<A>,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('claim-ref-write')(async (ctx) => {
    const { ref } = write;
    const after = write.createsAfter ?? 0;
    const start = ctx.now();
    const noted = (by: ClaimRefNote['by'], answer: string, why?: string): void => {
      writer.note({
        op: write.op,
        by,
        ref,
        answer,
        ms: ctx.now() - start,
        ...(why === undefined ? {} : { why }),
      });
    };
    let why: string | undefined;
    if (writer.takes(ref, write.op)) {
      if (after > 0 && room !== undefined) await ctx.use(room(write.args, after));
      const tried = await ctx.use(write.byGit());
      if (tried.kind === 'done') {
        noted('git', tried.answer);
        return write.settled(tried.answer);
      }
      ({ why } = tried);
      if (tried.kind === 'unclear') {
        noted('git', 'unclear', why);
        return ctx.fail(unclear(ref, why));
      }
    }
    const asked = await ctx.use(asResult(write.byAPI()));
    if (asked.kind === 'ok') {
      noted('api', asked.value, why);
      return write.settled(asked.value);
    }
    if (asked.kind !== 'failure') return panic(causeOf(asked));
    if (asked.error.refused === undefined) noted('api', asked.error.class, why);
    return ctx.fail(asked.error);
  });
}

function toRefRow(row: unknown): RefRow | undefined {
  const ref = isRecord(row) ? textField(row, 'ref') : undefined;
  const object = isRecord(row) ? recordField(row, 'object') : undefined;
  const sha = object === undefined ? undefined : textField(object, 'sha');
  return ref === undefined || sha === undefined ? undefined : { ref, sha };
}

export function githubClaimRefs(context: ClaimRefsContext): ClaimRefsPort & ClaimRefReads {
  const { api, call, pagedRows } = ghTools(context);
  const writer = context.writer ?? claimRefWriter();
  const refSha = (short: string): Op<string | undefined, TrackerError> =>
    op<{ errors: TrackerError }>('claim-ref-sha')(async (ctx) => {
      const ref = refOf(short);
      const path = `${api}/git/matching-${ref}`;
      const found = await ctx.use(
        pagedRows('claim ref', path, (rows) => decodeAll(rows, toRefRow)),
      );
      return found.find((each) => each.ref === ref)?.sha;
    });
  const listed = (pattern: string): Op<readonly string[], TrackerError> =>
    op<{ errors: TrackerError }>('claim-refs')(async (ctx) => {
      const read = await ctx.use(asResult(context.remoteRefs(pattern)));
      if (read.kind === 'ok') return read.value;
      return read.kind === 'failure' ? ctx.fail(lostRead(read.error)) : panic(causeOf(read));
    });
  return {
    ...(writer.createsByAPI ? { refSha } : {}),
    claimRefs: () => listed(CLAIM_PATTERN),
    questionRefs: () => listed(QUESTION_PATTERN),
    createRef: (short, sha, createsAfter) => {
      const ref = refOf(short);
      const args = ['api', `${api}/git/refs`, '-f', `ref=${ref}`, '-f', `sha=${sha}`];
      return writeOf<'created' | 'exists'>(writer, context.room, {
        op: 'create',
        ref,
        args,
        createsAfter,
        byGit: () => writer.create(ref, sha),
        byAPI: () =>
          recovering<'created', 'exists'>(
            call(args, createsAfter),
            'created',
            refusedAs(REF_EXISTS, 'exists' as const),
          ),
        settled: (answer) => {
          if (answer === 'created') writer.made(ref, sha);
          else writer.ended(ref);
          return answer === 'created' ? 'created' : 'exists';
        },
      });
    },
    deleteRef: (short, createsAfter) => {
      const ref = refOf(short);
      const args = ['api', '-X', 'DELETE', `${api}/git/${ref}`];
      return writeOf<'deleted' | 'gone'>(writer, context.room, {
        op: 'delete',
        ref,
        args,
        createsAfter,
        byGit: () => writer.remove(ref),
        byAPI: () =>
          recovering<'deleted', 'gone'>(
            call(args, createsAfter),
            'deleted',
            refusedAs(REF_MISSING, 'gone' as const),
          ),
        settled: (answer) => {
          writer.ended(ref);
          return answer === 'deleted' ? 'deleted' : 'gone';
        },
      });
    },
  };
}
