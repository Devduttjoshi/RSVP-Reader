# Folio Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Private Profile Isolation**: `/users/{userId}` documents are strictly owner-only (`get`, `create`, `update`, `delete`). No user can read, list, or modify another user's profile or preferences. No raw email/phone/address PII is written to any public collection.
2. **Master Gate Relational Integrity**:
   - A `/users/{userId}/books/{bookId}` document cannot be created unless `/users/{userId}` exists and `ownerId == userId == request.auth.uid`.
   - A `/users/{userId}/books/{bookId}/chapters/{chapterId}` document cannot be created unless its parent book `/users/{userId}/books/{bookId}` exists and belongs to `userId`.
   - A `/users/{userId}/sessions/{sessionId}` document cannot be created unless `/users/{userId}` exists and `ownerId == userId == request.auth.uid`.
   - A `/reviews/{reviewId}` or `/sharedFavorites/{shareId}` document cannot be created unless `/users/{request.auth.uid}` exists and `authorId`/`sharerId == request.auth.uid`.
3. **Verified Email Gate**: Every write operation mandates `request.auth != null && request.auth.token.email_verified == true`.
4. **Strict Validation Blueprints & Zero Shadow Keys**: Every `create` enforces `hasAll` + `hasOnly`, type/size/regex checks, and server-side timestamps (`createdAt == request.time`, `updatedAt == request.time`). Every `update` invokes `isValid[Entity](incoming())`, enforces immutable fields (`ownerId`, `authorId`, `sharerId`, `createdAt`, `id`), and uses action-based `affectedKeys().hasOnly(...)`.
5. **No Blanket List Queries**: Every `allow list` evaluates `resource.data` against `request.auth.uid` or `resource.data.isPublic == true`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Operation | Expected Result |
|---|---------------|-------------|-------------------------------|-----------------|
| 1 | **Identity Spoofing (Book)** | `/users/alice/books/b1` | Authenticated as `bob`, `ownerId: "alice"` | `PERMISSION_DENIED` |
| 2 | **Shadow Field Injection** | `/users/alice/books/b1` | Valid book payload + extra `"isAdmin": true` | `PERMISSION_DENIED` |
| 3 | **Unverified Email Write** | `/users/alice` | `request.auth.token.email_verified == false` | `PERMISSION_DENIED` |
| 4 | **ID Poisoning** | `/users/alice/books/bad$id..too/long` | Invalid characters or >128 char doc ID | `PERMISSION_DENIED` |
| 5 | **Orphaned Chapter Write** | `/users/alice/books/nonexistent/chapters/c1` | Creating chapter without parent book | `PERMISSION_DENIED` |
| 6 | **Client Timestamp Forgery** | `/users/alice/sessions/s1` | `createdAt` set to past client timestamp != `request.time` | `PERMISSION_DENIED` |
| 7 | **Immutable Field Tampering** | `/reviews/r1` (update) | Changing `authorId` or `createdAt` on existing review | `PERMISSION_DENIED` |
| 8 | **Cross-User Private Review Read** | `/reviews/r_private` (get) | Authenticated as `bob`, reading Alice's `isPublic: false` review | `PERMISSION_DENIED` |
| 9 | **Blanket Collection Scraping** | `/users` (list) | Authenticated user listing all `/users` | `PERMISSION_DENIED` |
| 10 | **Value Poisoning on Update** | `/users/alice/books/b1` (update) | Updating `progressPercent: 999` or `status: "hacked"` | `PERMISSION_DENIED` |
| 11 | **Denial-of-Wallet Oversized String** | `/reviews/r2` (create) | `body` string length > 3000 characters | `PERMISSION_DENIED` |
| 12 | **Unauthorized Favorite Deletion** | `/sharedFavorites/sf1` (delete) | Authenticated as `bob`, deleting Alice's shared favorite | `PERMISSION_DENIED` |

## 3. Red Team Audit Checklist (Phase 5)

- **Shadow Update Test**: Verified `hasOnly` on all creates and `affectedKeys().hasOnly(...)` on all update actions.
- **Email Spoofing Test**: Verified `isVerifiedUser()` enforces `request.auth.token.email_verified == true`.
- **PII Blanket Test**: Verified `/users/{userId}` strictly checks `isOwner(userId)` with no `allow list`.
- **Query Trust Test**: Verified `allow list` on `books`, `chapters`, `sessions`, `reviews`, and `sharedFavorites` explicitly evaluates `resource.data`.
- **Value Poisoning Test**: Verified every `allow update` begins with `isValid[Entity](incoming())`.
