# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Master Source of Truth**: Only authenticated admins with a verified email (`request.auth.token.email_verified == true` and either bootstrapped email `qin.qanita@gmail.com` or an existing `/admins/{uid}` record) can create, update, or delete `/hub_config/{configId}` and `/media_assets/{mediaId}`.
2. **Public Display Safety**: Public visitors can only `get` `/hub_config/public` (never `list` `/hub_config`, never read `/media_assets` or `/admins`, and never write any collection).
3. **Immutable Audit & Ownership**: `createdByUid` and `createdAt` on `/hub_config/{configId}` and `ownerUid`, `id`, and `createdAt` on `/media_assets/{mediaId}` are immutable after creation, and server timestamps (`request.time`) are strictly enforced.
4. **No Self-Assigned Roles**: Users cannot create or elevate their own `/admins/{adminId}` record unless they are the verified bootstrapped admin.
5. **Bounded Arrays & Strings**: `sections` (<= 30), `links` (<= 100), `socialLinks` (<= 30), all string lengths, and all document IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars) are strictly bounded.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write to `hub_config/public`**: Anonymous client attempts `setDoc('/hub_config/public', validPayload)` -> Denied (`request.auth == null`).
2. **Unverified Email Spoof**: User signs in with `email == 'qin.qanita@gmail.com'` and `email_verified == false` attempting write -> Denied (`email_verified == true` required).
3. **Shadow Ghost Field Injection on `hub_config/public`**: Admin sends `{ ...validHubConfig, isAdminOverride: true }` -> Denied (`keys().hasOnly(...)`).
4. **Shadow Ghost Field Injection on `media_assets`**: Admin sends `{ ...validMedia, publicBypass: true }` -> Denied (`keys().hasOnly(...)`).
5. **Identity Spoofing on `media_assets`**: Admin A sets `ownerUid: 'other-uid-123'` -> Denied (`ownerUid == request.auth.uid`).
6. **Client-Forged Timestamp**: Admin sends `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()` -> Denied (`createdAt == request.time`).
7. **Immutable Field Tampering**: Admin attempts to modify `createdAt` or `createdByUid` on `hub_config/public` update -> Denied (`incoming().createdAt == existing().createdAt`).
8. **Self-Assigned Admin Escalation**: Non-admin user attempts `setDoc('/admins/' + uid, { uid, email, role: 'admin', createdAt: serverTimestamp() })` -> Denied (only bootstrapped admin can write `/admins`).
9. **Path ID Poisoning**: Attacker writes `/media_assets/` + 500-char string or `$bad.id` -> Denied (`isValidId(mediaId)`).
10. **Denial-of-Wallet Array Overflow**: Admin submits `links` with 101 items or `sections` with 31 items -> Denied (`size() <= MAX`).
11. **Value Type Poisoning**: Admin updates `background.blurAmount` to `"10px"` (string) or `overlayOpacity` to `999` -> Denied (`isValidHubConfig()` type & range check).
12. **Blanket List Scraping**: Unauthenticated or non-admin user attempts `getDocs(collection(db, 'hub_config'))` or `getDocs(collection(db, 'media_assets'))` -> Denied (`allow list: if false` on `hub_config`, `resource.data` owner/admin enforcement on `media_assets`).
