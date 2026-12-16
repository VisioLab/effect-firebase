# Where the core reaches into Effect internals

The core package relies on parts of Effect that are not public API, because there is no public way to do what it needs. ADR 0002 accepts this for deriving `toCodecFirestore`, and the `effect` peer range, `~4.2.1`, accepts only patch releases of the minor the packages are tested against (ADR 0005), trusting a patch to leave these internals alone. Every reliance is listed here, so that a change of Effect version knows what to check.

**`internal/schemaAST.ts`** holds the `@internal` `SchemaAST` helpers that deriving a canonical format needs, the same ones Effect uses to derive `toCodecJson`: `replaceEncoding`, `mapLink`, `replaceContextLastLink`, `applyToSelfOrLastLinkEncodingIdempotent` and `parameterFromString`. They exist at runtime but are stripped from Effect's type declarations, so each is typed there by hand. Keeping them together means a public API for canonical formats, should Effect add one, replaces that module alone.

**`internal/firestoreModel.ts`** reaches into Effect directly too, for what `FirestoreModel` builds on `VariantSchema`:

- `FieldTypeId`, the id `VariantSchema` tells a field by. A union carries it so that it is extracted variant by variant inside a struct, as a field is. Effect does not export it, so its value is written out.
- `SchemaAST.replaceContext`, which Effect strips a constructor default with, though its typings leave it out. An update's patch uses it to drop defaults (ADR 0011).
- `Variants.Class` defines each variant as a non-configurable property, so the patch `update` is defined on a subclass, shadowing it, rather than written over it. A class built this way is extended by the caller anyway, which is what its `Self` parameter is for.
- A `FirestoreModel.Union` is rebuilt rather than taken from Effect's own union: Effect builds the same, reading each member as its default variant so a class stays a class, but only Effect can extract that, and its union fixes the variants for good.

**`internal/callableClient.ts`** tells the schema of an Rpc's answer from the other schemas `RpcClient` asks its protocol to encode by the `representation` annotation Effect's `Schema.Exit` carries, `{ id: "effect/schema/Exit" }`, since `RpcClient.Protocol`'s `codecFor` is handed only the schema. The annotation is undocumented; `CallableRoundTrip.test.ts` fails if `Rpc.exitSchema` stops carrying it.

## Consequences

The two uses in `firestoreModel.ts` could move into `schemaAST.ts`, so that it really is the one place; until they do, an Effect upgrade has to check both modules, and `callableClient.ts` besides.
