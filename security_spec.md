# Security Specification — OpenInfraMap ONS SIN (Firestore)

## 1. Data Invariants
1. **Strict Per-User Isolation (`uid`):** Every document under `/users/{userId}` and its subcollections (`apiHistory`, `savedAssets`, `searchHistory`) is readable, listable, creatable, updatable, and deletable **only** when `request.auth != null && request.auth.uid == userId && resource/incoming.ownerId == request.auth.uid`.
2. **Email Verified Gate:** All writes require `request.auth.token.email_verified == true`.
3. **No Secrets in Firestore:** Passwords, JWTs, bearer tokens, and ArcGIS tokens are strictly forbidden in Firestore schemas; only server-side `process.env` holds secrets (`ONS_SINTEGRE_USERNAME`, `ONS_SINTEGRE_PASSWORD`, `ONS_ARCGIS_TOKEN`). The optional `sintegreUsernameHint` field is capped at 120 characters and strictly non-secret.
4. **Immutable Audit/History Entries:** `apiHistory`, `savedAssets`, and `searchHistory` allow `create`, `get`, `list`, and `delete` by the owner only — `update` is denied (`allow update: if false;`) to prevent rewriting recorded probe results or timestamps.
5. **Temporal Integrity:** `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on update.
6. **Strict Key Allowlists & Boundary Limits:** Every entity validates `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, enum allowlists, and explicit `.size()` caps on every string.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-user read:** User A attempts `get /users/USER_B` → `PERMISSION_DENIED`.
2. **Cross-user history list:** User A queries `/users/USER_B/apiHistory` → `PERMISSION_DENIED`.
3. **Owner spoofing on create:** User A creates `/users/USER_A/apiHistory/e1` with `ownerId: "USER_B"` → `PERMISSION_DENIED`.
4. **Unverified email write:** User with `email_verified: false` attempts `setDoc /users/USER_A` → `PERMISSION_DENIED`.
5. **Shadow field injection:** Payload includes `sintegrePassword: "secret"` or `isAdmin: true` → rejected by `hasOnly(...)` → `PERMISSION_DENIED`.
6. **Owner mutation on update:** User A updates `/users/USER_A` changing `ownerId` → `PERMISSION_DENIED`.
7. **Timestamp forgery:** User A creates `/users/USER_A` with client-supplied past `createdAt` != `request.time` → `PERMISSION_DENIED`.
8. **CreatedAt tampering on update:** User A updates `/users/USER_A` modifying `createdAt` → `PERMISSION_DENIED`.
9. **ID poisoning:** Document ID containing spaces or >128 characters (`'../admin'` or `'a'.repeat(200)`) → rejected by `isValidId()` → `PERMISSION_DENIED`.
10. **Invalid API slug enum:** `apiHistory` create with `apiSlug: "ArbitraryApi"` → `PERMISSION_DENIED`.
11. **Oversized string DoW:** `message` with length 2000 (>400 limit) in `apiHistory` → `PERMISSION_DENIED`.
12. **History record tampering:** User A attempts `updateDoc /users/USER_A/apiHistory/e1` changing `httpStatus: 200` → `PERMISSION_DENIED` (`allow update: if false`).
