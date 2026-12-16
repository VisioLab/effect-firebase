import { describe, expect, it } from "@effect/vitest";
import { Effect, Redacted, Schema, String } from "effect";
import { Base64Url } from "effect/encoding";
import * as IdTokenVerifier from "../../src/functions/IdTokenVerifier.ts";

const projectId = "demo-effect-firebase";

const validClaims = {
  iss: `https://securetoken.google.com/${projectId}`,
  aud: projectId,
  sub: "ada",
  iat: 0,
  auth_time: 0,
  exp: 3600,
};

const token = (
  claims: Record<string, unknown>,
  header: Record<string, unknown> = { alg: "none" },
) => `${Base64Url.encode(JSON.stringify(header))}.${Base64Url.encode(JSON.stringify(claims))}.`;

const verify = (raw: string) =>
  Effect.flatMap(Effect.service(IdTokenVerifier.IdTokenVerifier), ({ verify }) =>
    verify(Redacted.make(raw)),
  ).pipe(Effect.provide(IdTokenVerifier.layerEmulator({ projectId })));

const rejection = (raw: string) => Effect.map(Effect.flip(verify(raw)), ({ message }) => message);

describe("IdTokenVerifier.layerEmulator", () => {
  it.effect("turns an unsigned token into the Caller its sub names", () =>
    Effect.gen(function* () {
      const raw = token({ ...validClaims, role: "admin" });
      expect(yield* verify(raw)).toEqual({
        uid: "ada",
        token: { ...validClaims, role: "admin" },
        rawToken: raw,
      });
    }),
  );

  it.effect("rejects a signed token", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token(validClaims, { alg: "RS256" }))).toMatch(/alg/);
    }),
  );

  it.effect("rejects a token for another project", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token({ ...validClaims, aud: "another-project" }))).toMatch(/aud/);
      expect(
        yield* rejection(
          token({ ...validClaims, iss: "https://securetoken.google.com/another-project" }),
        ),
      ).toMatch(/iss/);
    }),
  );

  it.effect("rejects an empty or overlong sub", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token({ ...validClaims, sub: "" }))).toMatch(/sub/);
      expect(yield* rejection(token({ ...validClaims, sub: String.repeat("a", 129) }))).toMatch(
        /sub/,
      );
    }),
  );

  it.effect("rejects an expired token", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token({ ...validClaims, exp: 0 }))).toMatch(/exp/);
    }),
  );

  it.effect("rejects an iat or auth_time in the future", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token({ ...validClaims, iat: 10 }))).toMatch(/iat/);
      expect(yield* rejection(token({ ...validClaims, auth_time: 10 }))).toMatch(/auth_time/);
    }),
  );

  it.effect("rejects a token issued more than an hour ago", () =>
    Effect.gen(function* () {
      expect(yield* rejection(token({ ...validClaims, iat: -3601 }))).toMatch(/iat/);
    }),
  );

  it.effect("rejects what isn't a JWT", () =>
    Effect.gen(function* () {
      expect(yield* rejection("not-a-jwt")).toMatch(/Base64Url/);
      expect(yield* rejection("a.b.c")).toMatch(/Base64Url|JSON/);
      expect(yield* rejection(String.slice(0, -1)(token(validClaims)))).toMatch(
        /Missing key\n {2}at \[2\]/,
      );
      expect(yield* rejection(`${token(validClaims)}.extra`)).toMatch(
        /excess property\n {2}at \[3\]/,
      );
    }),
  );

  it.effect("keeps the schema's failure as the cause of the rejection", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(verify(token({ ...validClaims, sub: "" })));
      expect(Schema.isSchemaError(error.cause)).toBe(true);
      expect(error.message).toMatch(/sub/);
    }),
  );
});
