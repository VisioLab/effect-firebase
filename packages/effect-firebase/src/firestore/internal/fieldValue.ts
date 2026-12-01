import { Array, Equal, Hash, Inspectable, Predicate } from "effect";
import type * as FieldValue from "../FieldValue.ts";

/** `Equal` and `Hash` for a value equal only to itself, such as a sentinel. */
const identityEquality = (typeId: string) => ({
  [Equal.symbol](this: unknown, that: unknown): boolean {
    return this === that;
  },
  [Hash.symbol](): number {
    return Hash.string(typeId);
  },
});

// Elements are compared pairwise with `Equal.equals`, in order.
const elementsEquivalence = Array.makeEquivalence(Equal.asEquivalence<unknown>());

interface HasElements {
  readonly elements: ReadonlyArray<unknown>;
}

/**
 * `Equal` and `Hash` over the elements, for a value equal to another that
 * passes `isSameKind` with pairwise `Equal` elements in the same order.
 */
const elementsEquality = (typeId: string, isSameKind: (u: unknown) => u is HasElements) => ({
  [Equal.symbol](this: HasElements, that: unknown): boolean {
    return isSameKind(that) && elementsEquivalence(this.elements, that.elements);
  },
  [Hash.symbol](this: HasElements): number {
    return Hash.combine(Hash.string(typeId), Hash.array(this.elements));
  },
});

/** @internal */
export const ServerTimestampTypeId =
  "~@visiolab/effect-firebase/firestore/FieldValue/ServerTimestamp";

const ServerTimestampProto: FieldValue.ServerTimestamp = {
  ...Inspectable.BaseProto,
  [ServerTimestampTypeId]: ServerTimestampTypeId,
  toJSON() {
    return { _id: "ServerTimestamp" };
  },
  ...identityEquality(ServerTimestampTypeId),
};

/** @internal */
export const serverTimestamp: FieldValue.ServerTimestamp = Object.create(
  ServerTimestampProto,
) as FieldValue.ServerTimestamp;

/** @internal */
export const isServerTimestamp = (u: unknown): u is FieldValue.ServerTimestamp =>
  Predicate.hasProperty(u, ServerTimestampTypeId);

/** @internal */
export const IncrementTypeId = "~@visiolab/effect-firebase/firestore/FieldValue/Increment";

/** @internal */
export const isIncrement = (u: unknown): u is FieldValue.Increment =>
  Predicate.hasProperty(u, IncrementTypeId);

const IncrementProto: Omit<FieldValue.Increment, "by"> = {
  ...Inspectable.BaseProto,
  [IncrementTypeId]: IncrementTypeId,
  toJSON(this: FieldValue.Increment) {
    return { _id: "Increment", by: this.by };
  },
  [Equal.symbol](this: FieldValue.Increment, that: unknown): boolean {
    return isIncrement(that) && this.by === that.by;
  },
  [Hash.symbol](this: FieldValue.Increment): number {
    return Hash.combine(Hash.string(IncrementTypeId), Hash.number(this.by));
  },
};

/** @internal */
export const increment = (by: number): FieldValue.Increment => {
  if (!Number.isFinite(by)) {
    throw new Error(`Invalid Firestore increment: by must be a finite number, got ${by}`);
  }
  return Object.assign(Object.create(IncrementProto) as typeof IncrementProto, { by });
};

/** @internal */
export const decrement = (by: number): FieldValue.Increment => increment(-by);

/** @internal */
export const DeleteFieldTypeId = "~@visiolab/effect-firebase/firestore/FieldValue/DeleteField";

const DeleteFieldProto: FieldValue.DeleteField = {
  ...Inspectable.BaseProto,
  [DeleteFieldTypeId]: DeleteFieldTypeId,
  toJSON() {
    return { _id: "DeleteField" };
  },
  ...identityEquality(DeleteFieldTypeId),
};

/** @internal */
export const deleteField: FieldValue.DeleteField = Object.create(
  DeleteFieldProto,
) as FieldValue.DeleteField;

/** @internal */
export const isDeleteField = (u: unknown): u is FieldValue.DeleteField =>
  Predicate.hasProperty(u, DeleteFieldTypeId);

/** @internal */
export const ArrayUnionTypeId = "~@visiolab/effect-firebase/firestore/FieldValue/ArrayUnion";

/** @internal */
export const isArrayUnion = (u: unknown): u is FieldValue.ArrayUnion<unknown> =>
  Predicate.hasProperty(u, ArrayUnionTypeId);

const ArrayUnionProto: Omit<FieldValue.ArrayUnion<unknown>, "elements"> = {
  ...Inspectable.BaseProto,
  [ArrayUnionTypeId]: ArrayUnionTypeId,
  toJSON(this: FieldValue.ArrayUnion<unknown>) {
    return {
      _id: "ArrayUnion",
      elements: Array.map(this.elements, (element) => Inspectable.toJson(element)),
    };
  },
  ...elementsEquality(ArrayUnionTypeId, isArrayUnion),
};

/** @internal */
export const arrayUnion = <A>(...elements: ReadonlyArray<A>): FieldValue.ArrayUnion<A> =>
  Object.assign(Object.create(ArrayUnionProto) as typeof ArrayUnionProto, { elements });

/** @internal */
export const ArrayRemoveTypeId = "~@visiolab/effect-firebase/firestore/FieldValue/ArrayRemove";

/** @internal */
export const isArrayRemove = (u: unknown): u is FieldValue.ArrayRemove<unknown> =>
  Predicate.hasProperty(u, ArrayRemoveTypeId);

const ArrayRemoveProto: Omit<FieldValue.ArrayRemove<unknown>, "elements"> = {
  ...Inspectable.BaseProto,
  [ArrayRemoveTypeId]: ArrayRemoveTypeId,
  toJSON(this: FieldValue.ArrayRemove<unknown>) {
    return {
      _id: "ArrayRemove",
      elements: Array.map(this.elements, (element) => Inspectable.toJson(element)),
    };
  },
  ...elementsEquality(ArrayRemoveTypeId, isArrayRemove),
};

/** @internal */
export const arrayRemove = <A>(...elements: ReadonlyArray<A>): FieldValue.ArrayRemove<A> =>
  Object.assign(Object.create(ArrayRemoveProto) as typeof ArrayRemoveProto, { elements });
