import { describe, expect, it } from "@effect/vitest";
import { Equal, Option, Schema } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as DocumentReference from "../../src/firestore/DocumentReference.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";

class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
class Comment extends FirestoreModel.Class<Comment>("Comment")({ body: Schema.String }) {}

const Users = Collection.make("users", User);
const Posts = Users.subcollection("posts", Post);
const Comments = Posts.subcollection("comments", Comment);

/** A second `posts`, to pin down that a path is checked against every segment. */
const Orgs = Collection.make("orgs", User);
const OrgPosts = Orgs.subcollection("posts", Post);

const alice = Users.id.make("alice");
const hello = Posts.id.make("hello");
const first = Comments.id.make("first");

describe("fromPath", () => {
  it("references the document found at a path", () => {
    const ref = Option.getOrThrow(
      DocumentReference.fromPath(Comments, "users/alice/posts/hello/comments/first"),
    );
    expect(Equal.equals(ref, Comments.doc(alice, hello, first))).toBe(true);
  });

  it("refuses a path into another collection", () => {
    expect(Option.isNone(DocumentReference.fromPath(OrgPosts, "users/alice/posts/hello"))).toBe(
      true,
    );
    expect(Option.isNone(DocumentReference.fromPath(Posts, "users/alice"))).toBe(true);
    expect(Option.isNone(DocumentReference.fromPath(Posts, "users/alice/posts"))).toBe(true);
    expect(Option.isNone(DocumentReference.fromPath(Users, "users/alice/posts/hello"))).toBe(true);
  });

  it("refuses an empty id", () => {
    expect(Option.isNone(DocumentReference.fromPath(Posts, "users//posts/hello"))).toBe(true);
    expect(Option.isNone(DocumentReference.fromPath(Users, "users/"))).toBe(true);
  });
});
