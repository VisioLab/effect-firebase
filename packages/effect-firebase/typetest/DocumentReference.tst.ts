import {
  Collection,
  type CollectionReference,
  DocumentReference,
  FirestoreModel,
} from "@visiolab/effect-firebase/firestore";
import { Option, Schema } from "effect";
import { describe, expect, test } from "tstyche";

class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
class Comment extends FirestoreModel.Class<Comment>("Comment")({ body: Schema.String }) {}

const Users = Collection.make("users", User);
const Posts = Users.subcollection("posts", Post);
const Comments = Posts.subcollection("comments", Comment);

const alice = Users.id.make("alice");
const hello = Posts.id.make("hello");

describe("DocumentReference", () => {
  test("is what a definition's doc builds", () => {
    expect(Posts.doc(alice, hello)).type.toBe<DocumentReference.DocumentReference<typeof Posts>>();
  });
});

describe("CollectionReference", () => {
  test("is what a definition's collection builds", () => {
    expect(Posts.collection(alice)).type.toBe<
      CollectionReference.CollectionReference<typeof Posts>
    >();
  });
});

describe("fromPath", () => {
  test("references a document of the collection it was given", () => {
    expect(
      Option.getOrThrow(
        DocumentReference.fromPath(Comments, "users/alice/posts/hello/comments/first"),
      ),
    ).type.toBe<DocumentReference.DocumentReference<typeof Comments>>();
  });
});
