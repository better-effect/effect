# When a post is refused

- The shared account hits a rate limit when many agents post.
- A secondary rate limit is an HTTP 403 with the words "secondary rate limit". It blocks reads and writes for 5 to 15 minutes. The quota that `rate_limit` shows can still be high; it is a different limit. It hits the REST calls; the GraphQL calls usually keep working.
- Keep the text of the refused post in a file.
- Schedule a retry.
- Tell the team the decision directly.
