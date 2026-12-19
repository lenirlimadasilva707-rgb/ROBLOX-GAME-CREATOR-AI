# Security Spec — Roblox Game Creator AI

## 1. Data Invariants
- Every project in `/projects/{projectId}` requires an authenticated, email-verified user and `ownerId == request.auth.uid`.
- Every subcollection record (`scripts`, `uiScreens`, `chatMessages`, `assets`, `history`) enforces the parent project's `ownerId == request.auth.uid` on single-document operations and `resource.data.ownerId == request.auth.uid` on list queries.
- `users/{userId}` isolates PII (`email`, `displayName`) strictly to `userId == request.auth.uid` with `allow list: if false`.
- `role` on `users/{userId}` is locked to `'creator'` and cannot be modified by clients.
- All timestamps (`createdAt`, `updatedAt`) are strictly enforced against `request.time`.
- All IDs match `^[a-zA-Z0-9_\-]+$` with length 1–128.
- Private API keys (`GEMINI_API_KEY`) stay exclusively on the Node/Express server (`server.ts`).
- Outbound Roblox Creator Store fetches strictly validate hostnames against an allowlist (`apis.roblox.com`, `thumbnails.roblox.com`).

## 2. Adversarial Payloads Blocked ("Dirty Dozen")
1. Creating a project with `ownerId` set to another user's UID -> DENIED.
2. Creating a project with an unverified email token (`email_verified: false`) -> DENIED.
3. Updating a project with an extra shadow field `isVerified: true` -> DENIED (`affectedKeys().hasOnly`).
4. Updating a project's immutable `ownerId` or `createdAt` -> DENIED.
5. Listing `/projects` without scoping to `ownerId == request.auth.uid` -> DENIED.
6. Reading another user's `/users/{otherId}` profile -> DENIED.
7. Escalating `role` from `'creator'` to `'admin'` on user profile create/update -> DENIED.
8. Inserting a script into another user's project subcollection -> DENIED (Master Gate `get()`).
9. Injecting a 100KB string into a project `name` or document ID -> DENIED (`size()` + `isValidId`).
10. Spoofing `createdAt` with a client-side past/future timestamp -> DENIED (`request.time`).
11. Modifying an existing `chatMessages`, `assets`, or `history` record -> DENIED (`allow update: if false`).
12. Passing a forged `projectId` inside a subcollection document that differs from the path -> DENIED (`data.projectId == projectId`).
