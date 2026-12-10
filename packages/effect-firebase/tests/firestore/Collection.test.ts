import { describe, expect, it } from "@effect/vitest";
import { Array, Schema, pipe } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as DocumentSnapshot from "../../src/firestore/DocumentSnapshot.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";

class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
class Comment extends FirestoreModel.Class<Comment>("Comment")({ body: Schema.String }) {}

const Users = Collection.make("users", User);
const Posts = Users.subcollection("posts", Post);
const Comments = Posts.subcollection("comments", Comment);

/** A second `posts`, to pin down that ids brand off the path and not the segment. */
const Orgs = Collection.make("orgs", User);
const OrgPosts = Orgs.subcollection("posts", Post);

const alice = Users.id.make("alice");

const hello = Posts.id.make("hello");
const first = Comments.id.make("first");

describe("make", () => {
  it("carries the segments and the schema it was defined with", () => {
    expect(Users.path).toEqual(["users"]);
    expect(Comments.path).toEqual(["users", "posts", "comments"]);
    expect(Comments.segment).toBe("comments");
    expect(Comments.schema).toBe(Comment);
  });

  it("rejects segments Firestore cannot address", () => {
    expect(() => Collection.make("", User)).toThrow("must not be empty");
    expect(() => Collection.make("users/alice", User)).toThrow('must not contain "/"');
    expect(() => Collection.make("..", User)).toThrow('must not be "." or ".."');
    expect(() => Collection.make("__id__", User)).toThrow('must not match "__.*__"');
    expect(() => Users.subcollection("a/b", Post)).toThrow('must not contain "/"');
  });
});

/** A separately built `users/{id}/posts`, so references into it share paths with `Posts` but not the definition. */
const OtherPosts = Collection.make("users", User).subcollection("posts", Post);

describe("contains", () => {
  it("is true for a reference into the collection", () => {
    expect(Posts.contains(Posts.doc(alice, hello))).toBe(true);
  });

  it("is false for a reference into another collection, one sharing its segment included", () => {
    expect(Posts.contains(Users.doc(alice))).toBe(false);
    expect(Posts.contains(Comments.doc(alice, hello, first))).toBe(false);
    expect(Posts.contains(OrgPosts.doc(Orgs.id.make("acme"), OrgPosts.id.make("hello")))).toBe(
      false,
    );
  });

  it("is false for a separately built definition with the same path", () => {
    expect(OtherPosts.contains(Posts.doc(alice, hello))).toBe(false);
  });

  it("is true for an existing or missing snapshot of a document in the collection", () => {
    const ref = Posts.doc(alice, hello);
    expect(Posts.contains(DocumentSnapshot.existing(ref, { title: "Hello" }))).toBe(true);
    expect(Posts.contains(DocumentSnapshot.missing(ref))).toBe(true);
  });

  it("is false for a snapshot of a document in another collection", () => {
    const ref = Users.doc(alice);
    expect(Posts.contains(DocumentSnapshot.existing(ref, { name: "Alice" }))).toBe(false);
    expect(Posts.contains(DocumentSnapshot.missing(ref))).toBe(false);
  });

  it("does not depend on `this`, so it can be passed on as it is", () => {
    const docs = [
      DocumentSnapshot.existing(Users.doc(alice), { name: "Alice" }),
      DocumentSnapshot.missing(Posts.doc(alice, hello)),
    ];
    expect(
      pipe(
        docs,
        Array.filter(Posts.contains),
        Array.map((doc) => doc.ref.path),
      ),
    ).toEqual(["users/alice/posts/hello"]);
  });
});
