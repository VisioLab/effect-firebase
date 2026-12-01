---
"@visiolab/effect-firebase": minor
---

`Collection.DocumentReferenceEquivalence` and `Collection.CollectionReferenceEquivalence` check whether two references have the same path, whichever collection definitions built them, and `Collection.DocumentReferenceOrder` and `Collection.CollectionReferenceOrder` sort references by path in Firestore Order, as `DocumentPath.Order` sorts paths. `Equal.equals` on references stays strict: it compares the path and the definition, so a `HashSet` or `HashMap` still keeps references from different definitions apart. `Schema.toEquivalence` of a schema holding `FirestoreSchema.DocumentReference(…)` now compares references by path.
