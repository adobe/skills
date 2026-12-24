# Replica: check the CSS before the published gate

A push can leave old CSS on the edge. A new screenshot can still show it.
A saved screenshot can outlive the deploy too. Neither case can spend a round or finish a page.

## Approaches

- Check both gates and verify repeats. The owner chose this because a new capture alone cannot prove freshness.
- Reject every equal score. Different images can share a percentage because the report rounds to two decimals.
- Change only the instructions. A direct gate call can still reuse an old pass.

## Rules

1. Before capture or reuse, check each page's block CSS on the exact preview or live host.
   Check the response body, not a purge, an HTTP status or the local files alone.
   Bound the wait. On timeout, leave the page open without a verdict or a counted round.
2. After a deploy, use `--recapture-eds` on affected pages at each width. Never substitute an old pass or PNG.
   Keep normal resumes fast and leave the frozen source alone.
3. For a repeat on the same page, host, width and stage, check the CSS and the capture again.
   Report a fresh, unchanged result without another charge. A failure remains a failure.
   A changed capture or probe can produce a different result even at the same percentage.

## Implementation choices

Use the actual CSS files in the project and compare them with the decoded response bodies.
Do not change prototype or local gates. Use the existing delivery records to detect redeploys.
A deploy outside those records still needs the explicit flag. Add no dependency or remote write.
