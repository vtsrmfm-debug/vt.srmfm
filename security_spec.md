# Security Specification (Phase 0 TDD) — FlotteContrôle Firestore

## 1. Data Invariants
1. **Strict Ownership & Email Verification**: Every document under `/users/{userId}/...` belongs strictly to `userId`. Only the authenticated user with `request.auth.uid == userId` and `request.auth.token.email_verified == true` can read, list, create, update, or delete their own documents (with explicit `isAdmin()` override requiring `email_verified == true`).
2. **Immutable Identity & Creation Timestamps**: `ownerId` (or `uid` on profile) and `createdAt` are immutable after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
3. **Path Variable Hardening**: Every document ID (`userId`, `vehicleId`, `fieldKey`, `requestId`, `settingId`) must match `^[a-zA-Z0-9_\-]+$` and length `<= 128` (settings doc fixed to `'app'`).
4. **Strict Keys & Action-Based Updates**: Create operations enforce exact required & allowed keys (`hasAll` + `hasOnly`). Update operations validate the full entity schema (`isValid[Entity](incoming())`) and restrict modified keys via `affectedKeys().hasOnly(...)`.
5. **Terminal State Locking**: A repair request whose `status == 'CLOTUREE'` cannot be modified afterward except by a verified `isAdmin()`.
6. **Bounded Maps & Arrays**: Custom field maps on vehicles are capped at `<= 50` entries, dropdown options at `<= 30` strings (`<= 120` chars), M-ROUGE interventions at `<= 30` items, comparative quotes at `<= 3` items, and recipient lists (`to`, `cc`, `bcc`) at `<= 25` emails each.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Unauthenticated Read/List**: `GET /users/userA/vehicles` with `request.auth == null`.
2. **Cross-User PII Read**: `GET /users/userA/vehicles/v1` signed in as `userB` (verified email, non-admin).
3. **Cross-User List Scraping**: `LIST /users/userA/repairRequests` signed in as `userB`.
4. **Unverified Email Spoofing**: `CREATE /users/adminUid/vehicles/v1` with `email == 'hsalmi345@gmail.com'` and `email_verified == false`.
5. **Identity Spoofing on Create**: `CREATE /users/userA/vehicles/v1` signed in as `userA` with `ownerId: 'userB'`.
6. **Shadow / Ghost Field Injection**: `CREATE /users/userA/vehicles/v1` including extra field `isAdmin: true`.
7. **Update-Gap / Field Tampering**: `UPDATE /users/userA/vehicles/v1` changing immutable `createdAt` or `ownerId`.
8. **Timestamp Forgery**: `CREATE /users/userA/customFields/assurance` with client-supplied `createdAt` instead of `request.time`.
9. **ID Poisoning**: `CREATE /users/userA/vehicles/${'x'.repeat(300)}` or invalid characters `bad/id$1`.
10. **Denial of Wallet (Oversized String)**: `CREATE /users/userA/vehicles/v1` with `notes` of 50,000 characters (`> 4000`).
11. **Terminal State Shortcutting**: `UPDATE /users/userA/repairRequests/r1` when `existing().status == 'CLOTUREE'` as standard `userA` (non-admin).
12. **Unbounded Array / Invalid Type**: `CREATE /users/userA/repairRequests/r1` with `quotes.size() == 5` (`> 3`) or `kilometrage: "abc"` (string instead of number).
