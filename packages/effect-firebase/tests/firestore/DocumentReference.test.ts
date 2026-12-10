import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Array, Equal, Hash, Option, Schema, pipe } from "effect";
import * as Collection from "../../src/firestore/Collection.ts";
import * as DocumentPath from "../../src/firestore/DocumentPath.ts";
import * as DocumentReference from "../../src/firestore/DocumentReference.ts";
import * as FirestoreModel from "../../src/firestore/FirestoreModel.ts";
import * as FirestoreSchema from "../../src/firestore/FirestoreSchema.ts";
import { comparisonLaws } from "./laws.ts";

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

/**
 * Ids that share prefixes, and the characters around U+FFFF, so that two paths
 * often tie on a segment and differ on the next.
 */
const Ids = Schema.Literals(["a", "a-b", "\u{1F600}", "\uFFFF"]);
const hello = Posts.id.make("hello");
const first = Comments.id.make("first");

describe("DocumentReference", () => {
  it("appends its own id to the collection path", () => {
    expect(Users.doc(alice).path).toBe("users/alice");
    expect(Posts.doc(alice, hello).path).toBe("users/alice/posts/hello");
    expect(Comments.doc(alice, hello, first).path).toBe("users/alice/posts/hello/comments/first");
  });

  it("splits the ids into the ones addressing its collection and its own", () => {
    const comment = Comments.doc(alice, hello, first);
    expect(comment.id).toBe(first);
    expect(comment.ancestors).toEqual([alice, hello]);
    expect(comment.collection).toBe(Comments);
  });

  it("keeps the collection holding it", () => {
    const comment = Comments.doc(alice, hello, first);
    expect(comment.parent.path).toBe("users/alice/posts/hello/comments");
    expect(comment.parent.collection).toBe(Comments);
  });

  it("is also reachable from a collection reference", () => {
    const posts = Posts.collection(alice);
    expect(posts.doc(hello).path).toBe(Posts.doc(alice, hello).path);
    expect(posts.doc(hello).parent).toBe(posts);
  });
});

/** A separately built `users/{id}/posts`, so references into it share paths with `Posts` but not the definition. */
const OtherPosts = Collection.make("users", User).subcollection("posts", Post);

describe("DocumentReference.Equivalence", () => {
  it("holds for one path from different definitions, which are not Equal", () => {
    const self = Posts.doc(alice, hello);
    const that = OtherPosts.doc(alice, hello);
    expect(DocumentReference.Equivalence(self, that)).toBe(true);
    expect(Equal.equals(self, that)).toBe(false);
  });

  it("holds for one path from one definition, which are Equal and hash the same", () => {
    const self = Posts.doc(alice, hello);
    const that = Posts.doc(alice, hello);
    expect(DocumentReference.Equivalence(self, that)).toBe(true);
    expect(Equal.equals(self, that)).toBe(true);
    expect(Hash.hash(self)).toBe(Hash.hash(that));
  });

  it("does not hold for different paths", () => {
    expect(DocumentReference.Equivalence(Users.doc(alice), Users.doc(Users.id.make("bob")))).toBe(
      false,
    );
  });

  it("deduplicates references into several collections", () => {
    const refs = [Posts.doc(alice, hello), Users.doc(alice), OtherPosts.doc(alice, hello)];
    expect(
      pipe(
        Array.dedupeWith(refs, DocumentReference.Equivalence),
        Array.map((ref) => ref.path),
      ),
    ).toEqual(["users/alice/posts/hello", "users/alice"]);
  });
});

describe("DocumentReference.Order", () => {
  it("sorts references the way DocumentPath.Order sorts their paths", () => {
    const ab = Users.id.make("a-b");
    const a = Users.id.make("a");
    const x = Posts.id.make("x");
    const refs = [Users.doc(ab), Posts.doc(a, x), Users.doc(a)];
    expect(
      pipe(
        Array.sort(refs, DocumentReference.Order),
        Array.map((ref) => ref.path),
      ),
    ).toEqual(["users/a", "users/a/posts/x", "users/a-b"]);
    expect(
      pipe(
        refs,
        Array.map((ref) => DocumentPath.makeUnsafe(ref.path)),
        Array.sort(DocumentPath.Order),
        Array.map((path) => path.path),
      ),
    ).toEqual(["users/a", "users/a/posts/x", "users/a-b"]);
  });

  it("puts a character beyond U+FFFF after U+FFFF, as Firestore does", () => {
    const refs = [Users.doc(Users.id.make("\u{1F600}")), Users.doc(Users.id.make("\uFFFF"))];
    expect(
      pipe(
        Array.sort(refs, DocumentReference.Order),
        Array.map((ref) => ref.id),
      ),
    ).toEqual(["\uFFFF", "\u{1F600}"]);
  });

  it("compares one path from different definitions as 0", () => {
    const that = OtherPosts.doc(alice, hello);
    expect(DocumentReference.Order(Posts.doc(alice, hello), that)).toBe(0);
  });
});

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

comparisonLaws<DocumentReference.DocumentReference<typeof Posts>>("DocumentReference", {
  schema: FirestoreSchema.DocumentReference(Posts),
  equivalence: DocumentReference.Equivalence,
  order: DocumentReference.Order,
  clustered: Arbitrary.map(Arbitrary.schema(Schema.Tuple([Ids, Ids])), ([user, post]) =>
    Posts.doc(Users.id.make(user), Posts.id.make(post)),
  ),
});
