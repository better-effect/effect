# Handle a refused write

<when>

- The tracker refuses a write.
- Or the tracker refuses a read, or the pick tool fails, with HTTP 403 "secondary rate limit", or the network to the tracker is down.

</when>

<do>

- Push your work in progress.
- Wait the time that the tracker names. When it names none, wait 5 minutes. Then try again.
- Try at most 3 times. Then end the run. Your claim and its lease stay; the next run continues.
- While the tracker refuses reads, check your claim ref with <action>vcs:list-remote-claims</action>.
- Extend your lease when the tracker allows it.

</do>

<do-not>

- Do not retry in a loop.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/questions/when-a-post-is-refused.md`

</knowledge>
