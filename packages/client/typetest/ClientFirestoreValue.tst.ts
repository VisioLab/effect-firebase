import * as ClientFirestoreValue from "@visiolab/effect-firebase-client/firestore/ClientFirestoreValue";
import * as Collection from "@visiolab/effect-firebase/firestore/Collection";
import * as FirestoreModel from "@visiolab/effect-firebase/firestore/FirestoreModel";
import { Context, Effect, Schema, SchemaGetter } from "effect";
import * as ClientSdk from "firebase/firestore";
import { describe, expect, test } from "tstyche";

declare const sdk: ClientSdk.Firestore;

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
    expect(ClientFirestoreValue.toConverter(sdk, Posts)).type.toBe<
      ClientSdk.FirestoreDataConverter<Post, ClientSdk.DocumentData>
    >();
  });

  test("reads the model through `withConverter`", () => {
    const ref = ClientSdk.doc(sdk, "posts/hello").withConverter(
      ClientFirestoreValue.toConverter(sdk, Posts),
    );
    expect(ClientSdk.getDoc(ref)).type.toBe<Promise<ClientSdk.DocumentSnapshot<Post>>>();
  });

  test("refuses a model that encodes through a service", () => {
    // @ts-expect-error toConverter takes a collection whose model needs no services
    ClientFirestoreValue.toConverter(sdk, WriteSecrets);
  });

  test("refuses a model that decodes through a service", () => {
    // @ts-expect-error toConverter takes a collection whose model needs no services
    ClientFirestoreValue.toConverter(sdk, ReadSecrets);
  });
});
