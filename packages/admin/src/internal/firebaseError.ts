import { pipe, String } from "effect";

/** @internal */
export const codeOf = (cause: unknown): string | undefined =>
  typeof cause === "object" &&
  cause !== null &&
  "code" in cause &&
  typeof cause.code === "string" &&
  pipe(cause.code, String.includes("/"))
    ? cause.code
    : undefined;
