import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isProcessPath, processRoots } from '@better-effect/tools-process-docs';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import type { JobGit } from '@better-effect/zf-job-contract';
import { GitError, isoOf } from '@better-effect/zf-model';

export interface ProcessReads {
  readonly git: JobGit;
  readonly mainClone: string;
  readonly layout: ProcessLayout;
  readonly base: string;
  readonly changes: Map<number, ReadonlySet<string>>;
}

const noParent = (sha: string): GitError =>
  new GitError({ message: `the commit ${sha} has no parent`, args: [sha], stderr: '' });

function pageOfFile(file: string, { folder }: ProcessLayout): string {
  return file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : file;
}

function fileOfPage(page: string, layout: ProcessLayout): string {
  return isProcessPath(page, layout) ? page : `${layout.folder}/${page}`;
}

export function changedSince(ports: ProcessReads, time: number): Op<ReadonlySet<string>, GitError> {
  return op<{ errors: GitError }>('polish-changed')(async (ctx) => {
    const known = ports.changes.get(time);
    if (known !== undefined) return known;
    const { git, mainClone, layout, base } = ports;
    const range = { include: base, exclude: [], noMerges: false, since: isoOf(time) };
    const commits = await ctx.use(git.listCommits(mainClone, range));
    const oldest = commits.at(-1);
    let files: readonly string[] = [];
    if (oldest !== undefined) {
      const [parent] = await ctx.use(git.parentsOf(mainClone, oldest));
      if (parent === undefined) return ctx.fail(noParent(oldest));
      files = await ctx.use(git.changedFiles(parent, base, processRoots(layout)));
    }
    const pages = new Set(
      files.filter((file) => isProcessPath(file, layout)).map((file) => pageOfFile(file, layout)),
    );
    ports.changes.set(time, pages);
    return pages;
  });
}

export function existingOf(
  ports: ProcessReads,
  pages: readonly string[],
): Op<ReadonlySet<string>, GitError> {
  return op<{ errors: GitError }>('polish-existing')(async (ctx) => {
    const found = new Set<string>();
    for (const page of pages.filter((name) => name.endsWith('.md'))) {
      const file = fileOfPage(page, ports.layout);
      if ((await ctx.use(ports.git.showFile(ports.base, file))) !== undefined) found.add(page);
    }
    return found;
  });
}
