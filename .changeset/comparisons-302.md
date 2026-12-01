---
"@visiolab/effect-firebase": minor
---

`GeoPoint.Order` sorts geopoints by latitude, then longitude, the way Firestore sorts them, and `GeoPoint.Equivalence` checks whether two geopoints have the same latitude and longitude. `Equal.equals` on two geopoints now delegates to `GeoPoint.Equivalence`, and `Schema.toEquivalence` of a schema holding `FirestoreSchema.GeoPoint` compares with it.
