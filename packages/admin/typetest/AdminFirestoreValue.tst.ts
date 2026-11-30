import * as AdminFirestoreValue from "@visiolab/effect-firebase-admin/firestore/AdminFirestoreValue";
import * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import * as FirestoreModel from "@visiolab/effect-firebase/firestore/FirestoreModel";
import { Context, Effect, Schema, SchemaGetter } from "effect";
import type * as AdminSdk from "firebase-admin/firestore";
import { describe, expect, test } from "tstyche";

declare const sdk: AdminSdk.Firestore;

/** A service a document schema might decode or encode through. */
interface Secrets {
  readonly seal: (value: string) => string;
}
const Secrets = Context.Service<Secrets>("test/Secrets");

const SealedOnWrite = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transform((s: string) => s),
    encode: SchemaGetter.transformEffect((value: string) =>
      Effect.map(Secrets, (secrets) => secrets.seal(value)),
    ),
  }),
);

const SealedOnRead = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((value: string) =>
      Effect.map(Secrets, (secrets) => secrets.seal(value)),
    ),
    encode: SchemaGetter.transform((s: string) => s),
  }),
);

class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
class WriteSecret extends FirestoreModel.Class<WriteSecret>("WriteSecret")({
  token: SealedOnWrite,
}) {}
class ReadSecret extends FirestoreModel.Class<ReadSecret>("ReadSecret")({
  token: SealedOnRead,
}) {}

const Posts = Collection.make("posts", Post);
const WriteSecrets = Collection.make("write", WriteSecret);
const ReadSecrets = Collection.make("read", ReadSecret);

describe("toConverter", () => {
  test("builds the SDK's converter, typed by the model's read type", () => {
    expect(AdminFirestoreValue.toConverter(sdk, Posts)).type.toBe<
      AdminSdk.FirestoreDataConverter<Post, AdminSdk.DocumentData>
    >();
  });

  test("reads the model through `withConverter`", () => {
    const ref = sdk.doc("posts/hello").withConverter(AdminFirestoreValue.toConverter(sdk, Posts));
    expect<Awaited<ReturnType<typeof ref.get>>>().type.toBe<AdminSdk.DocumentSnapshot<Post>>();
  });

  test("refuses a model that encodes through a service", () => {
    // @ts-expect-error toConverter takes a collection whose model needs no services
    AdminFirestoreValue.toConverter(sdk, WriteSecrets);
  });

  test("refuses a model that decodes through a service", () => {
    // @ts-expect-error toConverter takes a collection whose model needs no services
    AdminFirestoreValue.toConverter(sdk, ReadSecrets);
  });
});
