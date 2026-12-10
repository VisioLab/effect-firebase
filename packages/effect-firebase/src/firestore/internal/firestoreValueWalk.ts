import { Array as Array_, Data, Equal, Option, pipe, Record as Record_, Result } from "effect";
import { FirestoreError } from "./firestoreError.ts";
import type * as FirestoreValue from "../FirestoreValue.ts";
import * as documentPath from "./documentPath.ts";
import * as fieldValue from "./fieldValue.ts";
import * as geoPoint from "./geoPoint.ts";
import * as timestamp from "./timestamp.ts";

/** @internal */
export type FieldPath = ReadonlyArray<string | number>;

/** @internal */
export const formatFieldPath = (path: FieldPath): string =>
  path.length === 0
    ? "the document"
    : `"${pipe(
        path,
        Array_.map((key, i) => (typeof key === "number" ? `[${key}]` : i === 0 ? key : `.${key}`)),
        Array_.join(""),
      )}"`;

const kinds = {
  bytes: (u: unknown): u is Uint8Array => u instanceof Uint8Array,
  timestamp: timestamp.isTimestamp,
  geoPoint: geoPoint.isGeoPoint,
  documentPath: documentPath.isDocumentPath,
  serverTimestamp: fieldValue.isServerTimestamp,
  increment: fieldValue.isIncrement,
  deleteField: fieldValue.isDeleteField,
  arrayUnion: fieldValue.isArrayUnion,
  arrayRemove: fieldValue.isArrayRemove,
} as const;

type Guarded<F> = F extends ((u: unknown) => u is infer A) ? A : never;

/** @internal */
export type Kinds = { readonly [K in keyof typeof kinds]: Guarded<(typeof kinds)[K]> };

const kindNames = Record_.keys(kinds);

const kindOf = (u: object): keyof Kinds | undefined =>
  pipe(
    kindNames,
    Array_.findFirst((kind) => kinds[kind](u)),
    Option.getOrUndefined,
  );

/** @internal */
export type Walk = (child: unknown, key: string | number) => unknown;

/** @internal */
export type Writer = {
  readonly [K in keyof Kinds]: (value: Kinds[K], walk: Walk) => unknown;
};

/** @internal */
export type Reader = (
  value: object,
  context: {
    readonly walk: (child: unknown, key: string | number) => FirestoreValue.FirestoreValue;
    readonly fail: (kind: string) => never;
  },
) => FirestoreValue.FirestoreValue | undefined;

/** @internal */
export const isMap = (u: unknown): u is Record<string, unknown> => {
  if (typeof u !== "object" || u === null) return false;
  const proto: unknown = Object.getPrototypeOf(u);
  return (
    (proto === Object.prototype || proto === null) && Object.getOwnPropertySymbols(u).length === 0
  );
};

const describe = (u: object): string => {
  const name = (u.constructor as { readonly name?: string } | undefined)?.name;
  return name === undefined ? "an object with no prototype" : `a ${name}`;
};

class Outside extends Data.Error<{
  readonly kind: string;
  readonly value: unknown;
  readonly path: FieldPath;
}> {}

const unhandled: unique symbol = Symbol("unhandled");

const walk = (
  value: unknown,
  visit: (
    u: object,
    walk: (child: unknown, key: string | number) => unknown,
    fail: (kind: string) => never,
  ) => unknown,
): unknown => {
  const path: Array<string | number> = [];
  const ancestors = new Set<object>();
  const within = (child: unknown, key: string | number): unknown => {
    path.push(key);
    try {
      return go(child);
    } finally {
      path.pop();
    }
  };
  const go = (u: unknown): unknown => {
    switch (typeof u) {
      case "boolean":
      case "number":
      case "string":
        return u;
      case "object":
        break;
      case "bigint":
      case "function":
      case "symbol":
      case "undefined":
        throw new Outside({
          kind: `a value of type ${typeof u}`,
          value: u,
          path: Array_.copy(path),
        });
    }
    if (u === null) return u;
    const fail = (kind: string): never => {
      throw new Outside({ kind, value: u, path: Array_.copy(path) });
    };
    if (ancestors.has(u)) return fail("a value that contains itself");
    ancestors.add(u);
    try {
      const out = visit(u, within, fail);
      if (out !== unhandled) return out;
      if (Array_.isArray(u)) return Array_.map(u, (e, i) => within(e, i));
      if (isMap(u)) {
        const map: Record<string, unknown> = {};
        for (const key of Record_.keys(u)) map[key] = within(u[key], key);
        return map;
      }
      return fail(describe(u));
    } finally {
      ancestors.delete(u);
    }
  };
  return go(value);
};

const write = (value: unknown, writer: Writer): unknown =>
  walk(value, (u, within) => {
    const kind = kindOf(u);
    return kind === undefined ? unhandled : writer[kind](u as never, within);
  });

const keep = <A>(value: A): A => value;

const checker: Writer = {
  bytes: keep,
  timestamp: keep,
  geoPoint: keep,
  documentPath: keep,
  serverTimestamp: keep,
  increment: keep,
  deleteField: keep,
  arrayUnion: (u, within) => Array_.forEach(u.elements, within),
  arrayRemove: (u, within) => Array_.forEach(u.elements, within),
};

/** @internal */
export const isFirestoreValue = (u: unknown): u is FirestoreValue.FirestoreValue => {
  try {
    write(u, checker);
    return true;
  } catch (e) {
    if (e instanceof Outside) return false;
    throw e;
  }
};

/** @internal */
export const equals = (self: unknown, that: unknown): boolean => {
  if (Object.is(self, that)) {
    return true;
  }
  if (typeof self !== "object" || typeof that !== "object" || self === null || that === null) {
    return false;
  }
  if (Array_.isArray(self) || Array_.isArray(that)) {
    return (
      Array_.isArray(self) &&
      Array_.isArray(that) &&
      self.length === that.length &&
      pipe(
        Array_.zip(self, that),
        Array_.every(([a, b]) => equals(a, b)),
      )
    );
  }
  const kind = kindOf(self);
  if (kind !== kindOf(that)) {
    return false;
  }
  switch (kind) {
    case undefined:
      return (
        isMap(self) &&
        isMap(that) &&
        Record_.size(self) === Record_.size(that) &&
        Record_.every(self, (value, key) => Record_.has(that, key) && equals(value, that[key]))
      );
    case "bytes": {
      const a = self as Uint8Array;
      const b = that as Uint8Array;
      return a.length === b.length && a.every((byte, i) => byte === b[i]);
    }
    case "arrayUnion":
    case "arrayRemove":
      return equals((self as Kinds["arrayUnion"]).elements, (that as Kinds["arrayUnion"]).elements);
    case "timestamp":
    case "geoPoint":
    case "documentPath":
    case "serverTimestamp":
    case "increment":
    case "deleteField":
      return Equal.equals(self, that);
  }
};

/** @internal */
export const toSdk = (value: FirestoreValue.FirestoreValue, writer: Writer): unknown => {
  try {
    return write(value, writer);
  } catch (e) {
    if (!(e instanceof Outside)) throw e;
    throw new globalThis.Error(
      `Cannot write ${e.kind} at ${formatFieldPath(e.path)}, which is not a Firestore Value`,
      { cause: e.value },
    );
  }
};

/** @internal */
export const fromSdk = (
  value: unknown,
  reader: Reader,
): Result.Result<FirestoreValue.FirestoreValue, FirestoreError> => {
  try {
    return Result.succeed(
      walk(value, (u, within, fail) => {
        const out = reader(u, {
          walk: within as (child: unknown, key: string | number) => FirestoreValue.FirestoreValue,
          fail,
        });
        return out === undefined ? unhandled : out;
      }) as FirestoreValue.FirestoreValue,
    );
  } catch (e) {
    if (!(e instanceof Outside)) throw e;
    return Result.fail(
      new FirestoreError({
        message: `Firestore holds ${e.kind} at ${formatFieldPath(e.path)}, which is not a Firestore Value`,
        code: undefined,
        cause: e.value,
      }),
    );
  }
};

/** @internal */
export const readDocument = (
  path: string,
  data: unknown,
  reader: Reader,
): Result.Result<FirestoreValue.FirestoreValue | undefined, FirestoreError> =>
  data === undefined
    ? Result.succeed(undefined)
    : Result.mapError(
        fromSdk(data, reader),
        (error) =>
          new FirestoreError({
            message: `Failed to read the document "${path}": ${error.message}`,
            code: undefined,
            cause: error.cause,
          }),
      );

const asIs: Reader = (u, { walk }) => {
  const kind = kindOf(u);
  if (kind === "arrayUnion" || kind === "arrayRemove") {
    Array_.forEach((u as Kinds["arrayUnion"]).elements, (element, i) => walk(element, i));
  }
  return kind === undefined ? undefined : (u as FirestoreValue.FirestoreValue);
};

/** @internal */
export const checkDocument = <A>(path: string, data: A): Result.Result<A, FirestoreError> =>
  Result.map(readDocument(path, data, asIs), () => data);
