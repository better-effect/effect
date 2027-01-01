export const HISTORY_QUERY = `query($owner:String!,$repo:String!,$number:Int!,$endCursor:String){
repository(owner:$owner,name:$repo){
issueOrPullRequest(number:$number){
__typename ... on Issue{
number title state url createdAt author{
__typename login}
 labels(first:100){
nodes{
name}
}
 blockedBy(first:100){
totalCount nodes{
number title state url}
}
 subIssuesSummary{
total completed}
 subIssues(first:100){
totalCount nodes{
number title state url}
}
 parent{
number title state url}
 closedByPullRequestsReferences(first:100,includeClosedPrs:true){
nodes{
number title state url}
}
 timelineItems(first:100,after:$endCursor){
pageInfo{
hasNextPage endCursor}
 nodes{
...events}
}
}
 ... on PullRequest{
number title state url createdAt author{
__typename login}
 labels(first:100){
nodes{
name}
}
 authorAssociation headRepository{
nameWithOwner}
 isInMergeQueue headRefName headRefOid body isDraft mergeable mergeStateStatus reviewDecision closingIssuesReferences(first:100){
nodes{
number title state url}
}
 commits(last:1){
nodes{
commit{
statusCheckRollup{
state}
}
}
}
 timelineItems(first:100,after:$endCursor){
pageInfo{
hasNextPage endCursor}
 nodes{
...events ... on PullRequestReview{
author{
__typename login}
 authorAssociation body state submittedAt url}
 ... on MergedEvent{
actor{
login}
 createdAt url}
 ... on PullRequestCommit{
commit{
authoredDate author{
name user{
login}
}
 messageHeadline url}
}
 ... on ReadyForReviewEvent{
actor{
login}
 createdAt}
 ... on ConvertToDraftEvent{
actor{
login}
 createdAt}
}
}
}
}
}
}
}
 fragment events on Node{
... on CrossReferencedEvent{actor{login} createdAt source{... on Issue{number title url} ... on PullRequest{number title url}}}
... on ReferencedEvent{actor{login} createdAt commit{messageHeadline url}}
... on SubIssueAddedEvent{actor{login} createdAt subIssue{number title url}}
... on SubIssueRemovedEvent{actor{login} createdAt subIssue{number title url}}
... on ParentIssueAddedEvent{actor{login} createdAt parent{number title url}}
... on ParentIssueRemovedEvent{actor{login} createdAt parent{number title url}}
... on BlockingAddedEvent{actor{login} createdAt blockedIssue{number title url}}
... on BlockingRemovedEvent{actor{login} createdAt blockedIssue{number title url}}
... on BlockedByAddedEvent{actor{login} createdAt blockingIssue{number title url}}
... on BlockedByRemovedEvent{actor{login} createdAt blockingIssue{number title url}}

__typename ... on IssueComment{
author{
__typename login}
 authorAssociation body createdAt url databaseId}
 ... on LabeledEvent{
actor{
login}
 createdAt label{
name}
}
 ... on UnlabeledEvent{
actor{
login}
 createdAt label{
name}
}
 ... on ClosedEvent{
actor{
login}
 createdAt}
 ... on ReopenedEvent{
actor{
login}
 createdAt}
 ... on RenamedTitleEvent{
actor{
login}
 createdAt previousTitle currentTitle}
 ... on AssignedEvent{
actor{
login}
 createdAt assignee{
... on User{
login}
}
}
}
`;
