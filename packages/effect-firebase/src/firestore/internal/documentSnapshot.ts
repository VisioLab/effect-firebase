import { Effect, Inspectable, Predicate, Schema } from "effect";
import type * as Collection from "../Collection.ts";
import type * as DocumentReference from "../DocumentReference.ts";
import type * as DocumentSnapshot from "../DocumentSnapshot.ts";
import * as firestoreValue from "./firestoreValue.ts";
import { attach, extraToJson, type WithExtra } from "./snapshotExtra.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/DocumentSnapshot";

/** @internal */
export const isDocumentSnapshot = (
  u: unknown,
): u is DocumentSnapshot.DocumentSnapshot<Collection.Any> => Predicate.hasProperty(u, TypeId);

/** @internal */
export const isExisting = <C extends Collection.Any>(
  self: DocumentSnapshot.DocumentSnapshot<C>,
): self is DocumentSnapshot.Existing<C> => self._tag === "Existing";

/** @internal */
export const isMissing = <C extends Collection.Any>(
  self: DocumentSnapshot.DocumentSnapshot<C>,
): self is DocumentSnapshot.Missing<C> => self._tag === "Missing";

interface ExistingImpl extends WithExtra {
  readonly ref: {
    readonly path: string;
    readonly collection: { readonly schema: Schema.Decoder<unknown> };
  };
  readonly id: string;
  readonly raw: unknown;
}

interface MissingImpl extends WithExtra {
  readonly ref: DocumentReference.DocumentReference<Collection.Any>;
  readonly id: string;
}

const ExistingProto = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  _tag: "Existing" as const,
  toJSON(this: ExistingImpl) {
    return {
      _id: "DocumentSnapshot",
      _tag: "Existing",
      ref: this.ref.path,
      raw: Inspectable.toJson(this.raw),
      ...extraToJson(this),
    };
  },
  get data(): Effect.Effect<unknown, Schema.SchemaError> {
    const self = this as unknown as ExistingImpl;
    return Effect.suspend(() =>
      Schema.decodeUnknownEffect(firestoreValue.toCodecFirestore(self.ref.collection.schema))(
        self.raw,
      ),
    );
  },
};

const MissingProto = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  _tag: "Missing" as const,
  toJSON(this: MissingImpl) {
    return { _id: "DocumentSnapshot", _tag: "Missing", ref: this.ref.path, ...extraToJson(this) };
  },
};

/** @internal */
export const existing = <C extends Collection.Any>(
  ref: DocumentReference.DocumentReference<C>,
  data: unknown,
  extra?: object,
): DocumentSnapshot.Existing<C> => {
  const self = Object.assign(Object.create(ExistingProto) as typeof ExistingProto, {
    ref,
    id: ref.id,
    raw: data,
  });
  return attach(self, extra) as unknown as DocumentSnapshot.Existing<C>;
};

/** @internal */
export const missing = <C extends Collection.Any>(
  ref: DocumentReference.DocumentReference<C>,
  extra?: object,
): DocumentSnapshot.Missing<C> => {
  const self: MissingImpl = Object.assign(Object.create(MissingProto) as typeof MissingProto, {
    ref,
    id: ref.id,
  });
  return attach(self, extra) as unknown as DocumentSnapshot.Missing<C>;
};

/** @internal */
export const make = <C extends Collection.Any>(
  ref: DocumentReference.DocumentReference<C>,
  data: unknown,
  extra?: object,
): DocumentSnapshot.DocumentSnapshot<C> =>
  data === undefined ? missing(ref, extra) : existing(ref, data, extra);
