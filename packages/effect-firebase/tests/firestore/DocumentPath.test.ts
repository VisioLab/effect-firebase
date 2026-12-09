import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Array, Equal, Hash, Option, Order, pipe, Schema } from "effect";
import * as DocumentPath from "../../src/firestore/DocumentPath.ts";
import * as FirestoreSchema from "../../src/firestore/FirestoreSchema.ts";
import { comparisonLaws } from "./laws.ts";

describe("make", () => {
  it("holds the path of the document it points at", () => {
    const path = Option.getOrThrow(DocumentPath.make("users/alice/posts/hello"));
    expect(DocumentPath.isDocumentPath(path)).toBe(true);
    expect(path.path).toBe("users/alice/posts/hello");
  });

  it("is None for a path that does not address a document", () => {
    expect(Option.isNone(DocumentPath.make("users"))).toBe(true);
    expect(Option.isNone(DocumentPath.make("users/alice/posts"))).toBe(true);
    expect(Option.isNone(DocumentPath.make("users//posts/hello"))).toBe(true);
    expect(Option.isNone(DocumentPath.make(""))).toBe(true);
  });
});

describe("makeUnsafe", () => {
  it("throws for a path that does not address a document", () => {
    expect(DocumentPath.makeUnsafe("users/alice").path).toBe("users/alice");
    expect(() => DocumentPath.makeUnsafe("users")).toThrow('"users"');
  });
});

describe("equality", () => {
  it("compares by path alone", () => {
    const self = DocumentPath.makeUnsafe("users/alice/posts/hello");
    const that = DocumentPath.makeUnsafe("users/alice/posts/hello");
    expect(Equal.equals(self, that)).toBe(true);
    expect(Hash.hash(self)).toBe(Hash.hash(that));
    expect(Equal.equals(self, DocumentPath.makeUnsafe("users/bob/posts/hello"))).toBe(false);
  });
});

describe("Order", () => {
  const sorted = (...paths: ReadonlyArray<string>) =>
    Array.map(
      Array.sort(Array.map(paths, DocumentPath.makeUnsafe), DocumentPath.Order),
      (path) => path.path,
    );

  it("compares segment by segment, so a shorter segment sorts first", () => {
    // A string compare puts `a-b/x` first, since `-` sorts before `/`.
    expect(sorted("a-b/x", "a/x")).toStrictEqual(["a/x", "a-b/x"]);
    expect(sorted("a/y", "a/x/c/z", "a/x")).toStrictEqual(["a/x", "a/x/c/z", "a/y"]);
  });

  it("compares each segment by code point, so characters beyond U+FFFF sort last", () => {
    // A string compare puts U+1F600 first: its UTF-16 code units start at U+D83D.
    expect(sorted("c/\u{1F600}", "c/\uFFFF", "c/\uE000")).toStrictEqual([
      "c/\uE000",
      "c/\uFFFF",
      "c/\u{1F600}",
    ]);
  });

  it("compares the same path as 0", () => {
    expect(DocumentPath.Order(DocumentPath.makeUnsafe("a/x"), DocumentPath.makeUnsafe("a/x"))).toBe(
      0,
    );
  });
});

describe("Equivalence", () => {
  it("holds for the same path, like Equal", () => {
    const self = DocumentPath.makeUnsafe("users/alice");
    expect(DocumentPath.Equivalence(self, DocumentPath.makeUnsafe("users/alice"))).toBe(true);
    expect(DocumentPath.Equivalence(self, DocumentPath.makeUnsafe("users/bob"))).toBe(false);
    expect(DocumentPath.Equivalence(self, DocumentPath.makeUnsafe("users/alice/posts/p"))).toBe(
      false,
    );
  });
});

comparisonLaws("DocumentPath", {
  schema: FirestoreSchema.DocumentPath,
  equivalence: DocumentPath.Equivalence,
  order: DocumentPath.Order,
  // Segments that share prefixes, and the characters around U+FFFF, so that
  // two paths often tie on a segment and differ on the next.
  clustered: Arbitrary.map(
    Arbitrary.schema(
      Schema.NonEmptyArray(
        Schema.Tuple([
          Schema.Literals(["a", "a-b", "\u{1F600}", "\uFFFF"]),
          Schema.Literals(["a", "a-b", "\u{1F600}", "\uFFFF"]),
        ]),
      ),
    ),
    (pairs) => DocumentPath.makeUnsafe(Array.join(Array.flatten(pairs), "/")),
  ),
});

describe("isDocumentPath", () => {
  it("refuses a map that only looks like one", () => {
    expect(DocumentPath.isDocumentPath({ path: "users/alice" })).toBe(false);
    expect(DocumentPath.isDocumentPath("users/alice")).toBe(false);
  });
});

describe("inspection", () => {
  it("prints the path", () => {
    expect(String(DocumentPath.makeUnsafe("users/alice"))).toBe("DocumentPath(users/alice)");
  });

  it("keeps the path it holds as JSON", () => {
    expect(DocumentPath.makeUnsafe("users/alice").toJSON()).toEqual({
      _id: "DocumentPath",
      path: "users/alice",
    });
  });
});

describe("pipe", () => {
  it("pipes the path through the functions, as the standalone pipe does", () => {
    const path = DocumentPath.makeUnsafe("users/carol");
    const min = Order.min(DocumentPath.Order)(DocumentPath.makeUnsafe("users/bob"));
    const max = Order.max(DocumentPath.Order)(DocumentPath.makeUnsafe("users/alice"));
    expect(path.pipe(min, max)).toBe(pipe(path, min, max));
    expect(path.pipe(min, max).path).toBe("users/bob");
  });
});
