import { describe, expect, it } from "@effect/vitest";
import { Equal, Hash, HashSet } from "effect";
import * as FieldValue from "../../src/firestore/FieldValue.ts";
import * as Patch from "../../src/firestore/Patch.ts";

describe("replace", () => {
  it("carries the value the struct is written as", () => {
    const value = { city: "Berlin" };
    expect(Patch.replace(value).value).toBe(value);
  });

  it("is told apart from a plain value", () => {
    expect(Patch.isReplace(Patch.replace({}))).toBe(true);
    expect(Patch.isReplace({ value: {} })).toBe(false);
  });

  it("implements Equal", () => {
    expect(Equal.isEqual(Patch.replace({ city: "Berlin" }))).toBe(true);
  });

  it("is equal to another that holds an equal value", () => {
    expect(Equal.equals(Patch.replace({ city: "Berlin" }), Patch.replace({ city: "Berlin" }))).toBe(
      true,
    );
    expect(Equal.equals(Patch.replace({ city: "Berlin" }), Patch.replace({ city: "Paris" }))).toBe(
      false,
    );
    expect(
      Equal.equals(Patch.replace({ tags: ["a", "b"] }), Patch.replace({ tags: ["b", "a"] })),
    ).toBe(false);
  });

  it("is never equal to the value it holds", () => {
    expect(Equal.equals(Patch.replace({ value: 1 }), { value: 1 })).toBe(false);
    expect(Equal.equals({ value: 1 }, Patch.replace({ value: 1 }))).toBe(false);
  });

  it("is never equal to a sentinel", () => {
    expect(Equal.equals(Patch.replace(["a"]), FieldValue.arrayUnion("a"))).toBe(false);
  });

  it("hashes by its value", () => {
    expect(Hash.hash(Patch.replace({ city: "Berlin" }))).toBe(
      Hash.hash(Patch.replace({ city: "Berlin" })),
    );
    expect(
      HashSet.size(
        HashSet.make(Patch.replace({ city: "Berlin" }), Patch.replace({ city: "Berlin" })),
      ),
    ).toBe(1);
  });

  it("says what it is when printed", () => {
    expect(Patch.replace({ city: "Berlin" }).toJSON()).toStrictEqual({
      _id: "Replace",
      value: { city: "Berlin" },
    });
  });
});
