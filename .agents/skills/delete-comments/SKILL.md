---
name: delete-comments
description: Purge code comments from the repo or a path, sorting each into Tautology, Stale, Excuse (filed as an issue) or Decision Record (moved into an ADR), then shrink the comments baseline.
disable-model-invocation: true
---

The repo bans code comments with the `comments/no-comments` lint rule (`tools/lint-plugin`). Comments that predate the rule are held in `comments-baseline.json`, a ratchet: it can only shrink. This skill works that baseline down. The argument is a path to purge; without one, purge everything in the baseline.

1. **Inventory.** Remove the in-scope files' keys from `comments-baseline.json` and run `vp lint <paths>`. Every `comments(no-comments)` error is a comment to handle. Done when you have the list.
2. **Classify and act** on every comment per [`CLASSIFY.md`](CLASSIFY.md). For more than about 100 comments, split the files into disjoint sets by directory and hand each set to a subagent with `CLASSIFY.md`, telling it to edit only its files, delete Excuses and Decision Records from code but file nothing and write no ADR, and report back each Excuse and each Decision Record verbatim with its location and a theme. Done when `vp lint <paths>` reports no `no-comments` error except the comments you chose to Keep.
3. **Record.** File the Excuse issues and write the Decision Records into ADRs per `CLASSIFY.md`. Done when every Excuse has an issue or an issue comment, and every Decision Record sits in an ADR.
4. **Shrink the baseline.** Run `vp run comments-baseline`. It re-adds only the comments you kept, and never one that was not baselined before.
5. **Verify.** `vp run check`, `vp test` and `vp run test-types` pass.
6. **Report** the count per category, the issues filed, the ADRs written or extended, each kept comment with its reason, and the comment lines removed (`git diff --stat`).
