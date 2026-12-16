/**
 * Phase 0 Payload-First Security TDD Test Suite for FlotteContrôle Firestore Rules
 * Verifies the "Dirty Dozen" attack payloads against the rules specification.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  existing?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read/list on vehicles',
    operation: 'list',
    path: '/users/userA/vehicles',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII read on vehicle doc',
    operation: 'get',
    path: '/users/userA/vehicles/v1',
    auth: { uid: 'userB', email: 'other@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user list scraping on repairRequests',
    operation: 'list',
    path: '/users/userA/repairRequests',
    auth: { uid: 'userB', email: 'other@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified email spoofing as admin email',
    operation: 'create',
    path: '/users/adminUid/vehicles/v1',
    auth: { uid: 'adminUid', email: 'hsalmi345@gmail.com', email_verified: false },
    payload: { ownerId: 'adminUid', syncUid: 'v1', matricule: '1234-A-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing ownerId on create',
    operation: 'create',
    path: '/users/userA/vehicles/v1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userB', syncUid: 'v1', matricule: '1234-A-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field injection',
    operation: 'create',
    path: '/users/userA/vehicles/v1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', syncUid: 'v1', matricule: '1234-A-1', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable ownerId / createdAt tampering on update',
    operation: 'update',
    path: '/users/userA/vehicles/v1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged createdAt timestamp on customField',
    operation: 'create',
    path: '/users/userA/customFields/assurance',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', fieldKey: 'assurance', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'ID poisoning (>128 chars or invalid slash)',
    operation: 'create',
    path: `/users/userA/vehicles/${'x'.repeat(200)}`,
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Denial of wallet oversized notes string (>4000 chars)',
    operation: 'create',
    path: '/users/userA/vehicles/v1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', syncUid: 'v1', matricule: '1234-A-1', notes: 'A'.repeat(10000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal state shortcutting on CLOTUREE repair request (non-admin)',
    operation: 'update',
    path: '/users/userA/repairRequests/r1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    existing: { status: 'CLOTUREE', ownerId: 'userA' },
    payload: { status: 'EN_ATTENTE_BC' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded quotes array or wrong kilometrage type',
    operation: 'create',
    path: '/users/userA/repairRequests/r1',
    auth: { uid: 'userA', email: 'a@example.com', email_verified: true },
    payload: { ownerId: 'userA', syncUid: 'r1', kilometrage: 'invalid', quotes: [1, 2, 3, 4, 5] },
    expected: 'PERMISSION_DENIED',
  },
];
