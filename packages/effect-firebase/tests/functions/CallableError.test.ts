import { describe, expect, it } from "@effect/vitest";
import { Schema } from "effect";
import * as CallableError from "../../src/functions/CallableError.ts";

const codeOf = (schema: Schema.Top) => Schema.resolveAnnotations(schema)?.callableErrorCode;

describe("built-in errors", () => {
  it("each carries its documented code", () => {
    expect(codeOf(CallableError.NotFound)).toBe("not-found");
    expect(codeOf(CallableError.PermissionDenied)).toBe("permission-denied");
    expect(codeOf(CallableError.Unauthenticated)).toBe("unauthenticated");
    expect(codeOf(CallableError.InvalidArgument)).toBe("invalid-argument");
    expect(codeOf(CallableError.AlreadyExists)).toBe("already-exists");
    expect(codeOf(CallableError.FailedPrecondition)).toBe("failed-precondition");
    expect(codeOf(CallableError.ResourceExhausted)).toBe("resource-exhausted");
    expect(codeOf(CallableError.Unavailable)).toBe("unavailable");
  });

  it("take an optional message", () => {
    expect(new CallableError.NotFound().message).toBe("");
    expect(new CallableError.NotFound({ message: "No such user" }).message).toBe("No such user");
  });
});

describe("CallableError.errorCode", () => {
  class Missing extends Schema.TaggedError<Missing, { readonly brand: unique symbol }>()(
    "Missing",
    {},
  ) {}

  it("sets the code of an error schema", () => {
    expect(codeOf(Missing.pipe(CallableError.errorCode("not-found")))).toBe("not-found");
  });

  it("leaves the schema it is given without a code", () => {
    void Missing.pipe(CallableError.errorCode("not-found"));
    expect(codeOf(Missing)).toBeUndefined();
  });
});
