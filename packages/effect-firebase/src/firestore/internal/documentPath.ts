import {
  Array,
  Equal,
  Equivalence as equivalence,
  Hash,
  Inspectable,
  Option,
  Order as order,
  pipe,
  Pipeable,
  Predicate,
  String,
} from "effect";
import type * as DocumentPath from "../DocumentPath.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/DocumentPath";

/** @internal */
export const documentPathPattern = /^[^/]+\/[^/]+(?:\/[^/]+\/[^/]+)*$/u;

const addressesDocument = (path: string): boolean => documentPathPattern.test(path);

/** @internal */
export const isDocumentPath = (u: unknown): u is DocumentPath.DocumentPath =>
  Predicate.hasProperty(u, TypeId) &&
  u[TypeId] === TypeId &&
  Predicate.hasProperty(u, "path") &&
  Predicate.isString(u.path);

/** @internal */
export const pathOrder: order.Order<string> = order.mapInput(
  order.Array(
    order.mapInput(order.Array(order.Number), (segment: string) =>
      pipe(
        segment,
        Array.fromIterable,
        Array.map((character) =>
          pipe(
            character,
            String.codePointAt(0),
            Option.getOrElse(() => 0),
          ),
        ),
      ),
    ),
  ),
  String.split("/"),
);

/** @internal */
export const pathEquivalence: equivalence.Equivalence<string> = equivalence.String;

/** @internal */
export const Equivalence: equivalence.Equivalence<DocumentPath.DocumentPath> = equivalence.mapInput(
  pathEquivalence,
  (self) => self.path,
);

/** @internal */
export const Order: order.Order<DocumentPath.DocumentPath> = order.mapInput(
  pathOrder,
  (self) => self.path,
);

const Proto: Omit<DocumentPath.DocumentPath, "path"> = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
  toJSON(this: DocumentPath.DocumentPath) {
    return { _id: "DocumentPath", path: this.path };
  },
  toString(this: DocumentPath.DocumentPath) {
    return `DocumentPath(${this.path})`;
  },
  [Equal.symbol](this: DocumentPath.DocumentPath, that: unknown): boolean {
    return isDocumentPath(that) && Equivalence(this, that);
  },
  [Hash.symbol](this: DocumentPath.DocumentPath): number {
    return Hash.string(this.path);
  },
};

/** @internal */
export const makeUnchecked = (path: string): DocumentPath.DocumentPath =>
  Object.assign(Object.create(Proto) as typeof Proto, { path });

/** @internal */
export const make = (path: string): Option.Option<DocumentPath.DocumentPath> =>
  addressesDocument(path) ? Option.some(makeUnchecked(path)) : Option.none();

/** @internal */
export const makeUnsafe = (path: string): DocumentPath.DocumentPath => {
  if (!addressesDocument(path)) {
    throw new Error(`Invalid Firestore document path "${path}": it must address a document`);
  }
  return makeUnchecked(path);
};
