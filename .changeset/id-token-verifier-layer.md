---
"@visiolab/effect-firebase": minor
---

Verify real Firebase ID tokens with `IdTokenVerifier.layer({ projectId })`, without `firebase-admin`. It checks RS256 signatures against Google's public keys for `securetoken@system.gserviceaccount.com`, fetched and cached through the `HttpClient` you provide, and the claims Firebase requires: `aud`, `iss`, `exp`, a non-empty `sub` of at most 128 characters, and `iat` and `auth_time` in the past. It doesn't check revocation.
