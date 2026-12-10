import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Array, Equal, Option, Schema, pipe } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as CollectionReference from "../../src/firestore/CollectionReference.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";
import { comparisonLaws } from "./laws.ts";

class User extends FirestoreModel.Class<User>("User")({ name: Schema.String }) {}
class Post extends FirestoreModel.Class<Post>("Post")({ title: Schema.String }) {}
class Comment extends FirestoreModel.Class<Comment>("Comment")({ body: Schema.String }) {}

const Users = Collection.make("users", User);
const Posts = Users.subcollection("posts", Post);
const Comments = Posts.subcollection("comments", Comment);

const alice = Users.id.make("alice");

/**
 * Ids that share prefixes, and the characters around U+FFFF, so that two paths
 * often tie on a segment and differ on the next.
 */
const Ids = Schema.Literals(["a", "a-b", "\u{1F600}", "\uFFFF"]);
const hello = Posts.id.make("hello");

describe("CollectionReference", () => {
  it("interleaves the ancestor ids with the segments", () => {
    expect(Users.collection().path).toBe("users");
    expect(Posts.collection(alice).path).toBe("users/alice/posts");
    expect(Comments.collection(alice, hello).path).toBe("users/alice/posts/hello/comments");
  });

  it("reports the collection id Firestore knows it by", () => {
    expect(Posts.collection(alice).id).toBe("posts");
    expect(Posts.collection(alice).ancestors).toEqual([alice]);
  });
});

/** A separately built `users/{id}/posts`, so references into it share paths with `Posts` but not the definition. */
const OtherPosts = Collection.make("users", User).subcollection("posts", Post);

describe("CollectionReference.Equivalence", () => {
  it("holds for one path from different definitions, which are not Equal", () => {
    const self = Posts.collection(alice);
    const that = OtherPosts.collection(alice);
    expect(CollectionReference.Equivalence(self, that)).toBe(true);
    expect(Equal.equals(self, that)).toBe(false);
  });

  it("does not hold for different paths", () => {
    expect(
      CollectionReference.Equivalence(
        Posts.collection(alice),
        Posts.collection(Users.id.make("bob")),
      ),
    ).toBe(false);
  });
});

describe("CollectionReference.Order", () => {
  it("sorts references the way Firestore sorts their paths, segment by segment", () => {
    const refs = [
      Posts.collection(Users.id.make("a-b")),
      Comments.collection(Users.id.make("a"), Posts.id.make("x")),
      Posts.collection(Users.id.make("a")),
    ];
    expect(
      pipe(
        Array.sort(refs, CollectionReference.Order),
        Array.map((ref) => ref.path),
      ),
    ).toEqual(["users/a/posts", "users/a/posts/x/comments", "users/a-b/posts"]);
  });

  it("compares one path from different definitions as 0", () => {
    const that = OtherPosts.collection(alice);
    expect(CollectionReference.Order(Posts.collection(alice), that)).toBe(0);
  });
});

type PostsOrComments =
  | CollectionReference.CollectionReference<typeof Posts>
  | CollectionReference.CollectionReference<typeof Comments>;

const isComments = (
  ref: PostsOrComments,
): ref is CollectionReference.CollectionReference<typeof Comments> => ref.collection === Comments;

/** Collection references at two depths, so that orders compare paths of different lengths. */
const collectionReferences = <A extends string>(ids: Schema.Codec<A, unknown>) =>
  Arbitrary.map(
    Arbitrary.schema(Schema.Tuple([ids, Schema.Option(ids)])),
    ([user, post]): PostsOrComments =>
      Option.match(post, {
        onNone: () => Posts.collection(Users.id.make(user)),
        onSome: (post) => Comments.collection(Users.id.make(user), Posts.id.make(post)),
      }),
  );

comparisonLaws<PostsOrComments>("CollectionReference", {
  arbitrary: collectionReferences(Schema.String.check(Schema.isPattern(/^[^/]+$/u))),
  copy: (ref) =>
    isComments(ref) ? Comments.collection(...ref.ancestors) : Posts.collection(...ref.ancestors),
  equivalence: CollectionReference.Equivalence,
  order: CollectionReference.Order,
  clustered: collectionReferences(Ids),
});
