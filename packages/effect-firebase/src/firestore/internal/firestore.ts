import { Array, Context, Effect, pipe, Result, Schema, Stream, String } from "effect";
import type * as Collection from "../Collection.ts";
import type * as DocumentReference from "../DocumentReference.ts";
import type * as CollectionReference from "../CollectionReference.ts";
import type * as CollectionGroup from "../CollectionGroup.ts";
import type * as DocumentSnapshot from "../DocumentSnapshot.ts";
import type * as Firestore from "../Firestore.ts";
import type * as FirestoreModel from "../FirestoreModel.ts";
import type * as QuerySnapshot from "../QuerySnapshot.ts";
import * as collectionGroup from "./collectionGroup.ts";
import * as documentSnapshot from "./documentSnapshot.ts";
import * as firestoreValue from "./firestoreValue.ts";
import * as firestoreValueWalk from "./firestoreValueWalk.ts";
import * as querySnapshot from "./querySnapshot.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/Firestore";

/** @internal */
export const TransactionTypeId = "~@visiolab/effect-firebase/firestore/Firestore/Transaction";

type Source = CollectionReference.CollectionReference<Collection.Any> | CollectionGroup.Any;

const idOf = (path: string): string => pipe(path, String.split("/"), Array.lastNonEmpty);

const resolve = (
  source: Source,
): {
  readonly selector: Firestore.CollectionSelector;
  readonly refOf: (
    path: string,
  ) => Result.Result<
    DocumentReference.DocumentReference<Collection.Any>,
    Firestore.UndefinedCollectionError
  >;
} =>
  collectionGroup.isCollectionGroup(source)
    ? {
        selector: { _tag: "CollectionGroup", id: source.id },
        refOf: (path) => collectionGroup.documentAt(source, path),
      }
    : {
        selector: { _tag: "Collection", path: source.path },
        refOf: (path) => Result.succeed(source.doc(source.collection.id.make(idOf(path)))),
      };

const documentSnapshotOf = <C extends Collection.Any, Extra extends object>(
  ref: DocumentReference.DocumentReference<C>,
  read: Firestore.DocumentRead<Extra>,
): Result.Result<DocumentSnapshot.DocumentSnapshot<C> & Extra, Firestore.FirestoreError> =>
  Result.map(
    firestoreValueWalk.checkDocument(ref.path, read.data),
    (data) =>
      documentSnapshot.make(ref, data, read.extra) as DocumentSnapshot.DocumentSnapshot<C> & Extra,
  );

const querySnapshotOf = <Extra extends object>(
  refOf: ReturnType<typeof resolve>["refOf"],
  read: Firestore.QueryRead<Extra>,
): Result.Result<
  QuerySnapshot.QuerySnapshot<Collection.Any, Extra> & Extra,
  Firestore.FirestoreError | Firestore.UndefinedCollectionError
> =>
  Result.map(
    Result.all(
      Array.map(read.docs, (doc) =>
        Result.flatMap(refOf(doc.path), (ref) =>
          Result.map(firestoreValueWalk.checkDocument(ref.path, doc.data), (data) =>
            documentSnapshot.existing(ref, data, doc.extra),
          ),
        ),
      ),
    ),
    (docs) =>
      querySnapshot.make(docs, read.extra) as QuerySnapshot.QuerySnapshot<Collection.Any, Extra> &
        Extra,
  );

const encode = <S extends Schema.Top>(schema: S, data: S["Type"]) =>
  Schema.encodeEffect(firestoreValue.toCodecFirestore(schema))(data);

const encodeCreate = <C extends Collection.Any>(collection: C, data: Firestore.Create<C>) => {
  const schema: Collection.DocumentSchema<C>["create"] = collection.schema.create;
  return encode(schema, data) as Effect.Effect<
    Firestore.DocumentData,
    Schema.SchemaError,
    Collection.DocumentSchema<C>["create"]["EncodingServices"]
  >;
};

const encodeUpdate = <C extends Collection.Any, Mode extends FirestoreModel.UpdateMode>(
  collection: C,
  data: Firestore.Update<C, Mode>,
  mode: Mode | undefined,
) => {
  const schema = (
    mode === "unchecked" ? collection.schema.updateUnchecked : collection.schema.update
  ) as Firestore.UpdateSchema<C, Mode>;
  return encode(schema, data) as Effect.Effect<
    Firestore.DocumentData,
    Schema.SchemaError,
    Collection.DocumentSchema<C>["update"]["EncodingServices"]
  >;
};

interface Target<ReadOptions, Extra extends object>
  extends
    Pick<
      Firestore.MakeOptions<ReadOptions, never, Extra>,
      "getDoc" | "setDoc" | "updateDoc" | "deleteDoc"
    >,
    Partial<Pick<Firestore.MakeOptions<ReadOptions, never, Extra>, "getDocs">> {
  readonly name: string;
}

const operations = <ReadOptions, Extra extends object>(target: Target<ReadOptions, Extra>) => {
  const span = (name: string) => Effect.withSpan(`${target.name}.${name}`);

  const getDocs = target.getDocs;

  return {
    getDoc: <C extends Collection.Any>(
      ref: DocumentReference.DocumentReference<C>,
      options?: ReadOptions,
    ) =>
      Effect.flatMap(target.getDoc(ref.path, options), (read) =>
        Effect.fromResult(documentSnapshotOf(ref, read)),
      ).pipe(span("getDoc")),

    getDocs:
      getDocs === undefined
        ? undefined
        : (source: Source, options?: ReadOptions) => {
            const { selector, refOf } = resolve(source);
            return Effect.flatMap(getDocs(selector, options), (read) =>
              Effect.fromResult(querySnapshotOf(refOf, read)),
            ).pipe(span("getDocs"));
          },

    setDoc: <C extends Collection.Any>(
      ref: DocumentReference.DocumentReference<C>,
      data: Firestore.Create<C>,
    ) =>
      Effect.flatMap(encodeCreate(ref.collection, data), (encoded) =>
        target.setDoc(ref.path, encoded),
      ).pipe(span("setDoc")),

    updateDoc: <C extends Collection.Any, Mode extends FirestoreModel.UpdateMode = "checked">(
      ref: DocumentReference.DocumentReference<C>,
      data: Firestore.Update<C, Mode>,
      options?: Firestore.UpdateOptions<Mode>,
    ) =>
      Effect.flatMap(encodeUpdate(ref.collection, data, options?.mode), (encoded) =>
        target.updateDoc(ref.path, encoded),
      ).pipe(span("updateDoc")),

    deleteDoc: <C extends Collection.Any>(ref: DocumentReference.DocumentReference<C>) =>
      target.deleteDoc(ref.path).pipe(span("deleteDoc")),
  };
};

const transactionOf = <Operations extends Firestore.TransactionOperations>(
  transaction: Operations,
): Firestore.BuiltTransaction<Operations> => {
  const readMany = transaction.getDocs;
  const { getDoc, getDocs, setDoc, updateDoc, deleteDoc } = operations<never, {}>({
    name: "Firestore.Transaction",
    getDoc: (path) => transaction.getDoc(path),
    getDocs: readMany === undefined ? undefined : (selector) => readMany(selector),
    setDoc: transaction.setDoc,
    updateDoc: transaction.updateDoc,
    deleteDoc: transaction.deleteDoc,
  });
  const portable = {
    [TransactionTypeId]: TransactionTypeId,
    getDoc,
    setDoc,
    updateDoc,
    deleteDoc,
  } as const;
  return (
    getDocs === undefined ? portable : { ...portable, getDocs }
  ) as Firestore.BuiltTransaction<Operations>;
};

/** @internal */
export const make = <
  ReadOptions,
  ListenOptions,
  Extra extends object,
  Operations extends Firestore.TransactionOperations,
  TransactionServices,
>(
  options: Firestore.MakeOptions<
    ReadOptions,
    ListenOptions,
    Extra,
    Operations,
    TransactionServices
  >,
  Transaction: typeof Firestore.Transaction,
): Firestore.With<ReadOptions, ListenOptions, Extra, TransactionServices> & Firestore.Firestore => {
  const { getDoc, getDocs, setDoc, updateDoc, deleteDoc } = operations<ReadOptions, Extra>({
    name: "Firestore",
    getDoc: options.getDoc,
    getDocs: options.getDocs,
    setDoc: options.setDoc,
    updateDoc: options.updateDoc,
    deleteDoc: options.deleteDoc,
  });

  const addDoc = <C extends Collection.Any>(
    ref: CollectionReference.CollectionReference<C>,
    data: Firestore.Create<C>,
  ) =>
    Effect.flatMap(encodeCreate(ref.collection, data), (encoded) =>
      Effect.map(options.addDoc(ref.path, encoded), (id) => ref.doc(ref.collection.id.make(id))),
    ).pipe(Effect.withSpan("Firestore.addDoc"));

  const streamDoc = <C extends Collection.Any>(
    ref: DocumentReference.DocumentReference<C>,
    listenOptions?: ListenOptions,
  ) =>
    Stream.mapEffect(options.streamDoc(ref.path, listenOptions), (read) =>
      Effect.fromResult(documentSnapshotOf(ref, read)),
    ).pipe(Stream.withSpan("Firestore.streamDoc"));

  const streamDocs = (source: Source, listenOptions?: ListenOptions) => {
    const { selector, refOf } = resolve(source);
    return Stream.mapEffect(options.streamDocs(selector, listenOptions), (read) =>
      Effect.fromResult(querySnapshotOf(refOf, read)),
    ).pipe(Stream.withSpan("Firestore.streamDocs"));
  };

  const runTransaction = Effect.fn("Firestore.runTransaction")(function* <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    transactionOptions?: Firestore.TransactionOptions,
  ) {
    const context =
      yield* Effect.context<Exclude<R, Firestore.Transaction | TransactionServices>>();
    const offer = options.runTransaction.context;
    const maxAttempts = transactionOptions?.maxAttempts;

    return yield* options.runTransaction.run(
      (operations) => {
        const transaction = transactionOf(operations);
        const withTransaction = Context.add(context, Transaction, transaction);
        return Effect.provideContext(
          effect,
          (offer === undefined
            ? withTransaction
            : Context.merge(withTransaction, offer(transaction))) as Context.Context<R>,
        );
      },
      maxAttempts === undefined ? {} : { maxAttempts },
    );
  });

  const service: Firestore.With<ReadOptions, ListenOptions, Extra, TransactionServices> = {
    getDoc,
    getDocs: getDocs as Firestore.With<ReadOptions, never, Extra>["getDocs"],
    setDoc,
    updateDoc,
    deleteDoc,
    addDoc,
    streamDoc,
    streamDocs: streamDocs as Firestore.With<never, ListenOptions, Extra>["streamDocs"],
    runTransaction,
  };
  return { [TypeId]: TypeId, ...service } as typeof service & Firestore.Firestore;
};
