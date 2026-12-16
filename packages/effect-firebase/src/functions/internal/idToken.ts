/** @internal */
import { Clock, Duration, Effect, Schema, String as String_ } from "effect";
import type { Signature } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { type Jwks, Jwt } from "effect/jose";
import type * as Caller from "../Caller.ts";

const issuerOf = (projectId: string) => `https://securetoken.google.com/${projectId}`;

const idTokenLifetime = Duration.hours(1);

const firebaseOnlyClaims = (now: number) => ({
  sub: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  auth_time: Schema.Finite.check(Schema.isLessThanOrEqualTo(now)),
});

const josePolicyAndFirebaseOnlyClaims = (projectId: string, now: number) => ({
  ...firebaseOnlyClaims(now),
  aud: Schema.Literal(projectId),
  iss: Schema.Literal(issuerOf(projectId)),
  exp: Schema.Finite.check(Schema.isGreaterThan(now)),
  iat: Schema.Finite.check(
    Schema.isBetween({ minimum: now - Duration.toSeconds(idTokenLifetime), maximum: now }),
  ),
});

const withOtherKeys = <Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

const Segment = <S extends Schema.Top>(schema: S) =>
  Schema.StringFromBase64Url.pipe(Schema.decodeTo(Schema.fromJsonString(schema)));

const UnsignedHeader = Schema.Struct({ alg: Schema.Literal("none") });

const UnsignedToken = (projectId: string, now: number) =>
  Schema.Tuple([
    Segment(UnsignedHeader),
    Segment(withOtherKeys(josePolicyAndFirebaseOnlyClaims(projectId, now))),
    Schema.String,
  ]);

/** @internal */
export const nowInSeconds: Effect.Effect<number> = Effect.map(Clock.currentTimeMillis, (millis) =>
  Math.floor(millis / 1000),
);

const callerOf = (
  token: string,
  claims: Readonly<Record<string, unknown>> & { readonly sub: string },
): Caller.Caller => ({ uid: claims.sub, token: claims, rawToken: token });

/** @internal */
export const verifyUnsigned = (
  projectId: string,
  token: string,
): Effect.Effect<Caller.Caller, Schema.SchemaError> =>
  Effect.flatMap(nowInSeconds, (now) =>
    Effect.map(
      Schema.decodeUnknownEffect(UnsignedToken(projectId, now))(String_.split(token, ".")),
      ([, claims]) => callerOf(token, claims),
    ),
  );

/** @internal */
export const googleJwksUrl =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

/** @internal */
export const verifySigned = (
  projectId: string,
  token: string,
): Effect.Effect<Caller.Caller, Jwt.JwtError, Jwks.Jwks | Signature.Signature> =>
  Effect.flatMap(nowInSeconds, (now) =>
    Effect.map(
      Jwt.verifyWithKeySet(withOtherKeys(firebaseOnlyClaims(now)), token, {
        algorithms: ["RS256"],
        issuer: issuerOf(projectId),
        audience: projectId,
        maxTokenAge: idTokenLifetime,
        requiredClaims: ["exp"],
      }),
      ({ claims }) => callerOf(token, claims),
    ),
  );

/** @internal */
export const mintUnsigned = (options: {
  readonly projectId: string;
  readonly uid: string;
  readonly claims?: Readonly<Record<string, unknown>> | undefined;
}): Effect.Effect<string> =>
  Effect.map(nowInSeconds, (now) => {
    const header = { alg: "none", typ: "JWT" };
    const claims = {
      ...options.claims,
      iss: issuerOf(options.projectId),
      aud: options.projectId,
      sub: options.uid,
      user_id: options.uid,
      auth_time: now,
      iat: now,
      exp: now + Duration.toSeconds(idTokenLifetime),
      firebase: { identities: {}, sign_in_provider: "custom" },
    };
    return `${Base64Url.encode(JSON.stringify(header))}.${Base64Url.encode(JSON.stringify(claims))}.`;
  });
