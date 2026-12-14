# Keep your claim alive

<when>

- You hold a claim.

</when>

<do>

- Beat after each step of your work, and at least once in each beat interval.
- A beat updates your one "claim" comment: the new end of the lease, the step that you are in, and your last pushed commit.
- Keep the comment id returned when you post the claim; edit that same comment for each beat. When you lost the id, <action>tracker:find-own-claim-comment</action> prints it.
- Start a long process in the background. Beat while it runs.
- The preflight, a push with its pre-push hook, a gate run, a full test run and a build are long processes. A lease lapsed during a 30-minute gate run with no beat, and another worker took the claim (#3058, 13 Dec). Each one can run longer than one lease: a GREEN run beat only before and after them, and its lease ended during the push (#609, 13 Dec). Start the beat loop before the preflight and before the push, and stop it after the hand-off.
- No beat script ships with the process: write the loop yourself, in the scratchpad directory of your session, not in your worktree. A loop file in the worktree is an untracked file of the branch, and a plan round that edits only the issue body has no worktree. Three runs wrote it in the scratchpad with no rule for it (#355, #2277, #3060, 14 Dec). Write its process id to a file when it starts. Sleep in steps of at most 10 seconds, and check a stop file after each step, so that a stop takes effect at once. To stop the loop, create the stop file, or end the process by its id. A loop ended by a signal exits with a code above 128 (143 or 144): that is the expected end, not a failure. Do not stop it with a pattern match on the command line: other runs have loops with the same command. The same holds for each long process that you start in the background, for example the preflight or an affected run: write its process id to a file when you start it, and stop it by that id when main moves. A run stopped its preflight with a pattern match, which can also stop the same command of another worker (#772, 14 Dec). Two runs had to guess the loop and its stop (#833, #1158, 13 Dec).
- A beat loop in a background script does not get the `gh` token of your shell, and its calls fail with `API rate limit exceeded for <IP>`. Run <action>tracker:export-token</action> in the shell that starts the loop, before you start it.
- Each beat sets the lease to <fact>limits:lease</fact> from now. Never set a shorter lease: a run on #882 set five minutes, and its lease ended during its checks (14 Dec).
- A beat can come late, for example when the machine is busy. When your lease has not ended yet, beat at once and go on: the claim is still yours. When it ended, read the markers as the next line says before you do anything else. A run on #3165 found a gap of 7 minutes between two beats and had to guess (14 Dec).
- Before each beat and before each push, read the newest "claim" or <fact>tracker.markers:released</fact> marker of the item.
- When that marker is not your own claim, your claim ended: stop, push nothing more, and remove your worktree.
- A <fact>tracker.markers:released</fact> marker with your agent id that this run did not post comes from another run of your slot. It ends your claim too. Read the marker at each beat, not once at the start: one read before 15 beats misses it.
- When your claim comment holds a step, a lease or a commit that you did not write, another run of your slot is alive. End this run before you beat: do not edit the comment, push nothing, stop your own processes, and leave the worktree to the other run. A dead run cannot write a beat after the start of this run, so a foreign beat newer than your start always means a live run. Post your trace note (`ai-sdlc/responsibilities/work/write-the-trace-note.md`) with a `stop` line for this reason before you end.
- A trace note of another run of your slot tells nothing about whether that run is alive: a run posts its trace note at its end, also a run that ended with a `stop` line because a third run was alive. Decide by the beat and the processes, as the line above says. One exception: a trace note of your slot on the item, posted after the newest beat, with no `stop` line for a live run, comes from the run that wrote that beat. That run ended. When no process works in the worktrees of the issue, continue the claim at its step. Read each such trace note to its end before you decide: a `stop` line can be the last line. A run of worker-15 read the first 3 lines of a note, missed its `stop` line, then beat the claim of a live run and moved its worktree (#685, 13 Dec, 23:42). A note with a `stop` line for a live run does not make the exception apply, also when that note comes from the run of the newest beat: end as for a live run, and the lease decides as the next line says. An edit that puts back the old text of a claim comment also moves the time of its newest beat. A run that puts back a comment that it beat by mistake writes the time of that edit in its trace note. A run of worker-15 could not tell whether a beat was a live beat or such a repair, and guessed (#685, 13 Dec, 23:49). Three runs of worker-16 on #3165 ended as for a live run while the run of the newest beat had posted its trace note, and the item waited until the lease lapsed (13 Dec, 19:58-20:03). Only a `stop` line that names a live run of your slot keeps the exception off. A `stop` line of a run that ended as for a live run names one, also when it says "not sure" or took a daemon of the build tool for a run: read it as written, and do not judge its evidence again. Two runs on #1158 and #3165 had to guess this (14 Dec, 07:45-07:48). A `stop` line for another reason, for example a step that the run did not reach, does not: a run of worker-15 on #914 claimed, wrote "claim kept for the next run" in a `stop` line and ended, and the next run ended as for a live run with no worktree and no process of the issue (14 Dec).
- The lease of that claim is the other run's to beat, also when it is near its end. When it lapses, the claim is free as `ai-sdlc/common-knowledge/claiming/claiming-work.md` says, and the next run takes it over there. The item waits until then. This is the rule, not a gap: write no `gap` line for it.
- A beat loop that runs in the background ends when the process it beats for ends. Count the two hours from the start of the newest process of the other run in the worktrees of the issue, for example its beat loop. A daemon of the build tool is no process of a run: it stays after its run ended, so skip it in this count and in each check for a live run. A run on #1158 had to choose between a beat loop and a daemon (14 Dec). When the processes of the other run started more than two hours ago and its claim shows no new commit in that time, the other run is stuck. Only a new commit or a new comment on the item counts as progress: a log file that a process still writes does not. Two runs of worker-13 on #1158 kept a beat loop of 07:57 as live after 10:00 because its preflight log grew, while a run of worker-9 on #3118 stopped a loop of the same age (14 Dec). Such a run is stuck (`ai-sdlc/common-knowledge/healing/signs.md`), and the line above does not apply: it is still your slot. Stop its processes, then continue the claim at its step with your own beats.
- When this run continues a claim of an earlier run, read the claim comment and look for that other run before your first beat. A first beat before the check writes over the beat of the live run.

</do>

<do-not>

- Do not post a new comment for a beat.
- Do not let one process hold you longer than <fact>limits:beat</fact>.
- Do not delete the claim of the agent that took over.

</do-not>

<then>

- The claim is still yours: go back to your task.
- The tracker refuses your write, or refuses a read of the beat with HTTP 403: `ai-sdlc/responsibilities/work/handle-a-refused-write.md`.
- Your claim ended after this run worked on the item (a beat, a push or a comment): write your trace note (`ai-sdlc/responsibilities/work/write-the-trace-note.md`) and end the run. Take no other item: `ai-sdlc/responsibilities/work/report-usage.md`.
- Your claim ended before this run did any work on the item: go back to your task. Start its list again.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
