# Handle a refused write

<when>

- The tracker refuses a write.
- Or the tracker refuses a read, or the pick tool fails, with HTTP 403 "secondary rate limit" or `API rate limit exceeded for user ID <n>`, or the network to the tracker is down. Both 403 texts can come while <action>tracker:read-rate-limit</action> shows requests left. Handle them the same way.

</when>

<do>

- On such a 403, first use the GraphQL forms. The actions that use `gh issue view`, `gh issue comment`, `gh issue edit` or `gh pr view` already go through GraphQL and keep working. For the REST actions, use <action>tracker:find-own-claim-comment-graphql</action>, <action>tracker:edit-comment-graphql</action> and <action>tracker:delete-claim-graphql</action>. Wait only when the GraphQL form is refused too, or when no GraphQL form exists (the pick tool, the dependency actions).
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
