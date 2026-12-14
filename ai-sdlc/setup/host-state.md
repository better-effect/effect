# Setup: the host state

- The host state is a folder of plain files in the admin folder of the main clone: `ai-sdlc-failures/` in the folder that `git rev-parse --git-common-dir` prints. Every worktree of the clone prints the same folder, so all runs of one host share it. No branch holds it.
- It holds the breakers (`breaker/<scope>/`) and the ledger of attempts (`attempts/<n>.<action>`).
- A `mkdir` without `-p` is atomic: when two runs create the same folder, exactly one succeeds.
- Could be used in its place: a key-value store with an atomic create, for example a lock service of the host.
- The scope of a call: an action whose command starts with `gh api graphql`, `gh issue` or `gh pr` is `tracker-graphql`. Each other `gh` action and the pick tool are `tracker-rest`. A `git` action that reaches `origin` (`fetch`, `push`, `ls-remote`) is `remote`.
- Each action sets `D` itself, so it runs from any worktree.

<actions>

- `open-breaker`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && mkdir -p "$D/breaker" && mkdir "$D/breaker/<scope>" && printf '%s\n' "<UTC end of cooldown>" > "$D/breaker/<scope>/until"` Exit 0: this run opened the breaker. Any other exit: the breaker was open already. Write nothing then.
- `read-breaker`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && if test -d "$D/breaker/<scope>"; then echo "open $(cat "$D/breaker/<scope>/until" 2>/dev/null)"; else echo closed; fi` It prints `closed`, or `open` and the end of the cooldown. `open` with no time: the end is not written yet.
- `take-probe`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && mkdir "$D/breaker/<scope>/probe"` Exit 0: this run probes. Any other exit: another run probes.
- `probe-tracker-rest`: `gh api repos/$R --jq .id`
- `probe-tracker-graphql`: `gh api graphql -f query='query{repository(owner:"better-effect",name:"effect"){id}}' --jq .data.repository.id`
- `probe-remote`: `git ls-remote origin HEAD`
- `close-breaker`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && rm -rf "$D/breaker/<scope>"`
- `reopen-breaker`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && printf '%s\n' "<UTC end of cooldown>" > "$D/breaker/<scope>/until" && rmdir "$D/breaker/<scope>/probe"`
- `drop-lost-probe`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && find "$D/breaker/<scope>" -maxdepth 1 -name probe -mmin +<minutes> -exec rmdir {} \;` The minutes are the age at which a probe is lost.
- `count-attempt`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && mkdir -p "$D/attempts" && f="$D/attempts/<n>.<action>" && echo $(( $(cat "$f" 2>/dev/null || echo 0) + 1 )) > "$f" && cat "$f"` It prints the count after this attempt. The action is its code without the tags, for example `vcs:push-branch`.
- `read-attempts`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && cat "$D/attempts/<n>.<action>" 2>/dev/null || echo 0`
- `clear-attempts`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && rm -f "$D/attempts/<n>.<action>"` It clears the count of one operation of issue <n>.
- `clear-item-attempts`: `D="$(git rev-parse --path-format=absolute --git-common-dir)/ai-sdlc-failures" && rm -f "$D/attempts/<n>."*` It clears the count of each operation of issue <n>.

</actions>
