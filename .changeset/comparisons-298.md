---
"@visiolab/effect-firebase": minor
---

`Timestamp.Equivalence` checks whether two timestamps are the same instant, at full precision, for combinators such as `Array.dedupeWith` and `Stream.changesWith`. `Equal.equals` on two timestamps now delegates to it, and `Schema.toEquivalence` of a schema holding `FirestoreSchema.Timestamp` compares with it.
