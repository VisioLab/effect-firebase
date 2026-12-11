---
name: delete-comments
description: Purge code comments from the repo or a path, sorting each into Tautology, Stale, Excuse (filed as an issue) or Decision Record (moved into an ADR), until `vp lint` reports none.
disable-model-invocation: true
---

The repo bans code comments with the `comments/no-comments` lint rule (`tools/lint-plugin`). This skill handles the comments it flags, such as in code brought in from elsewhere. The argument is a path to purge; without one, purge the whole repo.

1. **Inventory.** Run `vp lint <paths>`. Every `comments(no-comments)` error is a comment to handle. Done when you have the list.
2. **Classify and act** on every comment per [`CLASSIFY.md`](CLASSIFY.md). For more than about 100 comments, split the files into disjoint sets by directory and hand each set to a subagent with `CLASSIFY.md`, telling it to edit only its files, delete Excuses and Decision Records from code but file nothing and write no ADR, and report back each Excuse and each Decision Record verbatim with its location and a theme. Done when `vp lint <paths>` reports no `no-comments` error.
3. **Record.** File the Excuse issues and write the Decision Records into ADRs per `CLASSIFY.md`. Done when every Excuse has an issue or an issue comment, and every Decision Record sits in an ADR.
4. **Verify.** `vp run check`, `vp test` and `vp run test-types` pass.
5. **Report** the count per category, the issues filed, the ADRs written or extended, each comment you asked the user about, and the comment lines removed (`git diff --stat`).
