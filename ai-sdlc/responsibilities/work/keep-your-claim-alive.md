# Keep your claim alive

<when>

- You hold a claim.

</when>

<do>

- Beat after each step of your work, and at least once in each beat interval.
- A beat updates your one "claim" comment: the new end of the lease, the step that you are in, and your last pushed commit.
- Keep the comment id returned when you post the claim; edit that same comment for each beat. The comment holds your run id in its `run=` field; keep it in each beat. Post the claim with <action>tracker:post-comment</action>: it prints the URL of the comment, and the id is the number after `#issuecomment-`. A comment tool of the session can return no id: a run on #2632 posted with such a tool and had to look the id up (14 Dec). When you have no id, <action>tracker:find-own-claim-comment</action> prints it.
- Start a long process in the background. Beat while it runs.
- The preflight, a push with its pre-push hook, a gate run, a full test run and a build are long processes. A lease lapsed during a 30-minute gate run with no beat, and another worker took the claim (#3058, 13 Dec). Each one can run longer than one lease: a GREEN run beat only before and after them, and its lease ended during the push (#609, 13 Dec). Start the beat loop before the preflight and before the push, and stop it after the hand-off.
- No beat script ships with the process: write the loop yourself, in the scratchpad directory of your session, not in your worktree. A loop file in the worktree is an untracked file of the branch, and a plan round that edits only the issue body has no worktree. Three runs wrote it in the scratchpad with no rule for it (#355, #2277, #3060, 14 Dec). Write its process id to a file when it starts. Sleep in steps of at most 10 seconds, and check a stop file after each step, so that a stop takes effect at once. To stop the loop, create the stop file, or end the process by its id. A loop ended by a signal exits with a code above 128 (143 or 144): that is the expected end, not a failure. Do not stop it with a pattern match on the command line: other runs have loops with the same command. The same holds for each long process that you start in the background, for example the preflight or an affected run: write its process id to a file when you start it, and stop it by that id when main moves. A run stopped its preflight with a pattern match, which can also stop the same command of another worker (#772, 14 Dec). Two runs had to guess the loop and its stop (#833, #1158, 13 Dec).
- The loop beats once in each <fact>limits:beat</fact>. Before each beat it reads the newest marker with <action>tracker:read-newest-claim-marker</action>. Its line holds four parts: the URL of the comment, the creation time, the time of the newest beat, then the first line of the marker. The claim is still yours when the fourth part starts with `CLAIM ` and holds `run=<your run id>`. The line itself starts with the URL, so a test of the start of the whole line always fails (#1158). Find each field by its name. Do not match two fields in a fixed order: the order of the fields in a marker is not a contract (#1158, #3118).
- A beat loop in a background script does not get the `gh` token of your shell, and its calls fail with `API rate limit exceeded for <IP>`. Run <action>tracker:export-token</action> in the shell that starts the loop, before you start it.
- After you start the loop, check its first beat: within one <fact>limits:beat</fact>, the `updated_at` of your claim comment (<action>tracker:read-newest-claim-marker</action>) must be newer than the start of the loop. When it is not, the loop does not beat: stop it by its process id, and beat by hand after each step until a new loop passes this check (#3165, #3237).
- Before and after each long process, check that a process with the id in the file of the loop still runs. When none runs, the loop ended: beat by hand at once, start a new loop, and check its first beat (#3165).
- Each beat sets the lease to <fact>limits:lease</fact> from now. Never set a shorter lease: a run on #882 set five minutes, and its lease ended during its checks (14 Dec).
- A beat can come late, for example when the machine is busy. When your lease has not ended yet, beat at once and go on: the claim is still yours. When it ended, read the markers as the next line says before you do anything else. A run on #3165 found a gap of 7 minutes between two beats and had to guess (14 Dec).
- Before each beat, before each push and before each marker that you post (a ready marker, a verdict, a release), read the newest "claim" or <fact>tracker.markers:released</fact> marker of the item (#3135).
- When that marker is not the claim with your run id, your claim ended. The outcome of the run is `ownership-lost`: stop, push nothing more, and finish as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. A `released` marker ends your claim only when its `run=` field names your run id. A released marker that names another run id is stray: skip it (`ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`). When your claim is the holder and your claim ref is gone, create the ref again. Read the marker at each beat, not once at the start.
- Beat only the claim comment with your run id. A claim of another run of your slot is not yours to beat, also when its lease is near its end: its run id, its receipts and its lease decide (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`). The item waits until that run hands the claim on or its lease ends. The lease decides, not the age of the newest beat: a lease in the future means a live run, also when its beat is more than one beat interval old. The outcome of your run is `idle`: post no trace note and take no other line. This is the rule, not a gap: write no `gap` line and no `stop` line for it. Thirteen runs posted a trace note with a `stop` line for a live run of their slot, seven of them on #2170 (14 Dec).

</do>

<do-not>

- Do not post a new comment for a beat.
- Do not let one process hold you longer than <fact>limits:beat</fact>.
- Do not delete the claim of the agent that took over.

</do-not>

<then>

- The claim is still yours: go back to your task.
- A write or a read of the beat does not succeed, or the breaker of its scope is open: `ai-sdlc/responsibilities/work/handle-a-refused-write.md`.
- Your claim ended after this run worked on the item (a beat, a push or a comment): the outcome is `ownership-lost`. Write your trace note (`ai-sdlc/responsibilities/work/write-the-trace-note.md`) and end the run. Take no other item: `ai-sdlc/responsibilities/work/report-usage.md`.
- Your claim ended before this run did any work on the item: go back to your task. Start its list again.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`
- `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md`

</knowledge>
