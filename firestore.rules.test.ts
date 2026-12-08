/**
 * Verification suite for the "Dirty Dozen" Firestore security invariants defined in security_spec.md.
 * Intended to be run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`).
 */
export interface DirtyDozenScenario {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Unauthenticated write to hub_config/public',
    operation: 'create',
    path: 'hub_config/public',
    auth: null,
    payload: { profile: {}, background: {} },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email spoofing bootstrapped admin',
    operation: 'create',
    path: 'hub_config/public',
    auth: { uid: 'spoof-1', email: 'qin.qanita@gmail.com', email_verified: false },
    payload: { createdByUid: 'spoof-1', updatedByUid: 'spoof-1' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow ghost field injection on hub_config/public',
    operation: 'update',
    path: 'hub_config/public',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { isSuperAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field injection on media_assets',
    operation: 'create',
    path: 'media_assets/media-1',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { id: 'media-1', ownerUid: 'admin-1', extraGhost: 'hack' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing ownerUid on media_assets',
    operation: 'create',
    path: 'media_assets/media-2',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { id: 'media-2', ownerUid: 'victim-uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-forged createdAt timestamp',
    operation: 'create',
    path: 'media_assets/media-3',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { id: 'media-3', ownerUid: 'admin-1', createdAt: '2020-01-01T00:00:00.000Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable createdByUid tampering on update',
    operation: 'update',
    path: 'hub_config/public',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { createdByUid: 'hijacked-uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Self-assigned admin privilege escalation',
    operation: 'create',
    path: 'admins/attacker-uid',
    auth: { uid: 'attacker-uid', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker-uid', email: 'attacker@example.com', role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning on media_assets',
    operation: 'create',
    path: `media_assets/${'x'.repeat(200)}`,
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { id: 'x'.repeat(200) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Denial-of-Wallet array overflow (>100 links)',
    operation: 'update',
    path: 'hub_config/public',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { links: Array.from({ length: 101 }, (_, i) => ({ id: `l-${i}` })) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value type poisoning on background blurAmount',
    operation: 'update',
    path: 'hub_config/public',
    auth: { uid: 'admin-1', email: 'qin.qanita@gmail.com', email_verified: true },
    payload: { background: { mode: 'image', imageUrl: '', videoUrl: '', blurAmount: 'invalid', overlayOpacity: 999 } },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket list query scraping on hub_config or media_assets',
    operation: 'list',
    path: 'media_assets',
    auth: { uid: 'stranger-uid', email: 'stranger@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
