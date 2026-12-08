# Runbook: Naming

The naming pass looks for public names that compete: two names for one meaning, or one name with two meanings ([owner decision DL-170](https://github.com/better-effect/effect/issues/744)). Its findings are advice. It changes no code and no vocabulary. It opens no pull request.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

## Trigger

A T3 scheduled task, one pass every 15 minutes. The owner approves and creates the task. These are its settings:

| Setting           | Value                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working directory | one dedicated, persistent worktree of `better-effect/effect`, with dependencies installed                                                                     |
| Schedule          | `*/15 * * * *` UTC                                                                                                                                            |
| Model             | `gpt-6-luna`, high reasoning ([#1843](https://github.com/better-effect/effect/issues/1843))                                                                   |
| Prompt            | "Read AGENTS.md and docs/agent-guide/runbooks/naming.md in better-effect/effect. Run one naming pass and report the checkpoint and any decision issue links." |
| Permissions       | read the repository. Create issues, comment on them and set their labels. No push, no pull request, no settings                                               |

The schedule starts no workflow.

## Pick and claim

Take no claim ref. A local lock keeps two passes apart. Git ignores `ai-plans/naming/`.

```sh
mkdir -p ai-plans/naming && (set -C; : > ai-plans/naming/lock)
```

If this command fails, another pass holds the lock. End your pass. Remove the file at the end of your pass.

A stopped run can leave the file behind. Only the owner of the schedule removes it, after they confirm that the old run stopped.

## Steps

Start with row W01.

1. Update the worktree: `git fetch origin && git checkout --detach origin/main`.

2. **Handle answers first, on every pass** (row I47). List the closed naming decisions with the REST issues API, not with search:

   ```sh
   gh api --paginate "repos/better-effect/effect/issues?state=closed&labels=kind%3Adecision&per_page=100" \
     --jq '.[] | select((.body // "") | startswith("NAMING-KEY:")) | .number'
   ```

   For each issue with no `NAMING-HANDLED` comment:
   - Read the `ANSWER` comment. If there is none, report the issue and leave it.
   - If the answer changes the vocabulary, look for an issue with the line `Naming-follow-up: <key>`. If none exists, file one work issue with that line.
   - Comment `NAMING-HANDLED follow-up=#<n>`. If the answer keeps both names, comment `NAMING-HANDLED follow-up=none`.

3. Read the checkpoint. A new worktree starts at the commit that added the vocabulary gate.

   ```sh
   [ -f ai-plans/naming/last-main ] || echo 990f001f4d3d089a0374e83cf01291806af197c2 > ai-plans/naming/last-main
   git merge-base --is-ancestor "$(cat ai-plans/naming/last-main)" origin/main
   ```

   If the second command fails, stop and report. If the checkpoint equals `origin/main`, end the pass.

4. Find the next revision that added or changed a declaration. Run this block with `bash` from the worktree root.

   ```sh
   set -o pipefail
   names() {
     dir=$(mktemp -d) && git archive "$1" | tar -x -C "$dir" && node --input-type=module -e '
   import { readFileSync } from "node:fs";
   import { join } from "node:path";
   import { pathToFileURL } from "node:url";
   const root = process.argv[1];
   const check = await import(pathToFileURL(join(process.cwd(), "tools/scripts/vocabulary-check.ts")).href);
   const all = [...check.surfaceOccurrences(root), ...check.specOccurrences(root)];
   const vocabulary = check.parseVocabulary(readFileSync(check.VOCABULARY_FILE, "utf8"));
   const at = (o) => [o.file, o.line, o.name].join(":");
   const banned = new Set(check.findBanned(vocabulary, all).map(at));
   const lines = (file) => readFileSync(join(root, file), "utf8").split("\n");
   const rows = all.filter((o) => !banned.has(at(o))).map((o) =>
     [o.packages.join(","), o.kind, o.owner ?? "", o.name, lines(o.file)[o.line - 1].trim(), o.file, o.line].join("\t"));
   process.stdout.write([...new Set(rows)].sort().join("\n") + "\n");
   ' "$dir"
     rc=$?
     rm -rf "$dir"
     return "$rc"
   }
   rows() { names "$1" | cut -f1-5 | LC_ALL=C sort -u; }
   save() { printf '%s\n' "$1" > ai-plans/naming/last-main.tmp && mv ai-plans/naming/last-main.tmp ai-plans/naming/last-main; }
   for head in $(git rev-list --first-parent --reverse "$(cat ai-plans/naming/last-main)..origin/main"); do
     parent=$(git rev-parse "$head^1") && old=$(rows "$parent") && now=$(rows "$head") || { echo "failed at $head"; break; }
     new=$(comm -13 <(printf '%s\n' "$old") <(printf '%s\n' "$now"))
     if [ -n "$new" ]; then printf 'revision %s\n%s\n' "$head" "$new"; break; fi
     save "$head" || { echo "failed at $head"; break; }
   done
   ```

   The block moves the checkpoint past each revision with no new declaration. It stops at the first revision that has some, and prints them. Do step 5 and step 6 for that revision. Then run this block again. No output means that the checkpoint is at `origin/main`.

   If the output starts with `failed at`, report it and end the pass. The checkpoint stays before that revision.

   The comparison ignores the file and the line, so a moved declaration is not a candidate. To get `path:line`, read columns 6 and 7 of `names <revision>`. The command leaves out every name that the vocabulary check already reports or tolerates.

5. Judge the listed declarations in context. Use the naming rules DL-157, Q73a, DL-168 and DL-144. Put the declarations that compete into one group.
   - The naming key is the chosen meaning, then the sorted declaration identities (`package/owner/name`).
   - Look for an issue with the key before you file one, also after an unclear response. An open or closed issue with the key means that the group is filed. If an open one has no `QUESTION` comment, post the comment.
   - File at most ten new questions in one pass (row I46). The first line of the issue body is `NAMING-KEY: <meaning>:<package/owner/name,...>`, so that step 2 finds it.
   - Post the `QUESTION` as a comment, in the template of `docs/process.md`, "Owner questions". Send the text with `-F body=@<file>`.

   ```
   QUESTION
   Blocks: nothing. Two names compete in the public surface of <package>
   Options (ranked by AI legibility first, DL-235):
     A Keep `<proposed name>` for <meaning> and rename `<other name>` (<path>:<line>)
       AI: an agent that reads only the type and the error name picks the right call, because the name states the situation.
     B Keep both names and record the difference in the vocabulary
       AI: an agent must read the doc page to tell the two apart.
   Recommendation: <option>, because <governing rule>
   5W1H: Who: a worker, after the answer. What: <rename or vocabulary row>. Where: <path:line list>. When: the next code or process PR. Why: <rule>. How: <one line>
   Source revision: <sha>
   ```

6. When every group of the revision has its issue, move the checkpoint:

   ```sh
   printf '%s\n' <revision> > ai-plans/naming/last-main.tmp && mv ai-plans/naming/last-main.tmp ai-plans/naming/last-main
   ```

   If you reach the limit of ten, or a write fails, leave the checkpoint where it is and end the pass. The next pass skips the keys that are already filed.

## Done

Every closed naming decision with an answer has a `NAMING-HANDLED` comment. The checkpoint is at `origin/main`, or you reported why it is not. The lock file is gone.

## Handoff

The owner desk posts the answer and closes the decision (rows I04, I05). A follow-up issue enters the normal pipeline. Report the checkpoint and the links of the decision issues.
