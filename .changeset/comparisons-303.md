---
"@visiolab/effect-firebase": minor
---

`DocumentPath.Equivalence` checks whether two document paths address the same document, and `DocumentPath.Order` sorts them in Firestore Order: segment by segment, each segment by Unicode code point. Sorting by the path string gets this wrong, putting `a-b/x` before `a/x` and characters beyond U+FFFF too early. `Equal.equals` on two document paths now delegates to `DocumentPath.Equivalence`, `Schema.toEquivalence` of a schema holding `FirestoreSchema.DocumentPath` compares with it, and the In-memory Firestore sorts documents with `DocumentPath.Order`.
