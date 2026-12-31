import type {
  DormAllocation,
  DormBed,
  DormResident,
  LodgeGuest,
  LodgeReservation,
  LodgeRoom,
} from '@nexestate/types';
import {
  checkInLodgeReservation,
  createDormAllocation,
  createDormResident,
  createLodgeGuest,
  createLodgeReservation,
  moveInDormAllocation,
} from '@nexestate/api-client';

export type HospitalityMutationStatus = 'pending' | 'syncing' | 'conflict';

export type HospitalityMutation =
  | {
      id: string;
      kind: 'create_lodge_guest';
      localGuestId: string;
      clientIdempotencyKey: string;
      label: string;
      payload: Parameters<typeof createLodgeGuest>[0];
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    }
  | {
      id: string;
      kind: 'create_lodge_reservation';
      provisionalRef: string;
      localGuestId?: string | null;
      clientIdempotencyKey: string;
      label: string;
      payload: Parameters<typeof createLodgeReservation>[0];
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    }
  | {
      id: string;
      kind: 'check_in_lodge_reservation';
      reservationId: string;
      label: string;
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    }
  | {
      id: string;
      kind: 'create_dorm_resident';
      localResidentId: string;
      clientIdempotencyKey: string;
      label: string;
      payload: Parameters<typeof createDormResident>[0];
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    }
  | {
      id: string;
      kind: 'create_dorm_allocation';
      provisionalRef: string;
      localResidentId?: string | null;
      clientIdempotencyKey: string;
      label: string;
      payload: Parameters<typeof createDormAllocation>[0];
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    }
  | {
      id: string;
      kind: 'move_in_dorm_allocation';
      allocationId: string;
      label: string;
      createdAt: string;
      status: HospitalityMutationStatus;
      attempts: number;
      lastError?: string | null;
    };

export interface HospitalityFlushSummary {
  syncedCount: number;
  conflictCount: number;
  remainingCount: number;
  stoppedOnNetworkError: boolean;
}

const KIND_ORDER: Record<HospitalityMutation['kind'], number> = {
  create_lodge_guest: 0,
  create_dorm_resident: 0,
  create_lodge_reservation: 1,
  create_dorm_allocation: 1,
  check_in_lodge_reservation: 2,
  move_in_dorm_allocation: 2,
};

const DB_NAME = 'nexestate-hospitality-offline-v1';
const DB_VERSION = 1;
const STORE_CACHE = 'cache';
const STORE_QUEUE = 'sync_queue';
const STORE_META = 'meta';

let activeFlushPromise: Promise<HospitalityFlushSummary> | null = null;

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined';
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('timeout')
  );
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${rand}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function withCrossTabLock<T>(
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (
    typeof navigator !== 'undefined' &&
    'locks' in navigator &&
    typeof navigator.locks?.request === 'function'
  ) {
    return navigator.locks.request(name, fn);
  }
  return fn();
}

export async function readHospitalityCache<T>(key: string): Promise<T | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function writeHospitalityCache<T>(
  key: string,
  value: T,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota/private-mode errors gracefully
  }
}

export async function saveHospitalitySyncMeta(
  key: string,
  syncedAt: string,
): Promise<void> {
  if (!isBrowser()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put(syncedAt, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function getHospitalitySyncMeta(
  key: string,
): Promise<string | null> {
  if (!isBrowser()) return null;
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () =>
        resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Clears all cached hospitality snapshots and queued mutations (call on logout
 * or workspace switch so shared front-desk PCs never retain another org's data).
 */
export async function clearOfflineHospitalityCache(): Promise<void> {
  if (!isBrowser()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(
        [STORE_CACHE, STORE_QUEUE, STORE_META],
        'readwrite',
      );
      tx.objectStore(STORE_CACHE).clear();
      tx.objectStore(STORE_QUEUE).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function listHospitalityQueue(): Promise<HospitalityMutation[]> {
  if (!isBrowser()) return [];
  try {
    const db = await openDb();
    const items = await new Promise<HospitalityMutation[]>((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as HospitalityMutation[]) ?? []);
      req.onerror = () => resolve([]);
    });
    return items.sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind],
    );
  } catch {
    return [];
  }
}

async function putQueueItem(item: HospitalityMutation): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function rewriteDependentQueueItems(
  kind: 'guest' | 'resident',
  localId: string,
  serverId: string,
): Promise<void> {
  const items = await listHospitalityQueue();
  for (const item of items) {
    if (kind === 'guest' && item.kind === 'create_lodge_reservation') {
      const additional = item.payload.additionalGuestIds ?? [];
      const additionalChanged = additional.some((id) => id === localId);
      const guestChanged = item.payload.guestId === localId;
      const localChanged = item.localGuestId === localId;
      if (!additionalChanged && !guestChanged && !localChanged) continue;
      await putQueueItem({
        ...item,
        localGuestId: localChanged ? null : item.localGuestId,
        payload: {
          ...item.payload,
          guestId: guestChanged ? serverId : item.payload.guestId,
          ...(additionalChanged
            ? {
                additionalGuestIds: additional.map((id) =>
                  id === localId ? serverId : id,
                ),
              }
            : {}),
        },
      });
      continue;
    }
    if (kind === 'resident' && item.kind === 'create_dorm_allocation') {
      const residentChanged = item.payload.residentId === localId;
      const localChanged = item.localResidentId === localId;
      if (!residentChanged && !localChanged) continue;
      await putQueueItem({
        ...item,
        localResidentId: localChanged ? null : item.localResidentId,
        payload: {
          ...item.payload,
          residentId: residentChanged ? serverId : item.payload.residentId,
        },
      });
    }
  }
}

export async function removeHospitalityQueueItem(id: string): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function retryHospitalityQueueItem(id: string): Promise<void> {
  const items = await listHospitalityQueue();
  const target = items.find((i) => i.id === id);
  if (!target) return;
  await putQueueItem({ ...target, status: 'pending', lastError: null });
}

export async function enqueueLodgeGuest(
  payload: Parameters<typeof createLodgeGuest>[0],
): Promise<{ localGuestId: string; idempotencyKey: string; item: HospitalityMutation }> {
  const idempotencyKey = payload.clientIdempotencyKey || makeId('idem-lgst');
  const localGuestId = makeId('offline-lgst');
  const item: HospitalityMutation = {
    id: makeId('hq'),
    kind: 'create_lodge_guest',
    localGuestId,
    clientIdempotencyKey: idempotencyKey,
    label: `Guest: ${payload.name}`,
    payload: { ...payload, clientIdempotencyKey: idempotencyKey },
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
  };
  await putQueueItem(item);
  return { localGuestId, idempotencyKey, item };
}

export async function enqueueLodgeReservation(
  payload: Parameters<typeof createLodgeReservation>[0],
  label: string,
  localGuestId?: string | null,
): Promise<{ provisionalRef: string; item: HospitalityMutation }> {
  const idempotencyKey = payload.clientIdempotencyKey || makeId('idem-lres');
  const provisionalRef = `OFF-RES-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const item: HospitalityMutation = {
    id: makeId('hq'),
    kind: 'create_lodge_reservation',
    provisionalRef,
    localGuestId: localGuestId ?? null,
    clientIdempotencyKey: idempotencyKey,
    label: `${provisionalRef} · ${label}`,
    payload: { ...payload, clientIdempotencyKey: idempotencyKey },
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
  };
  await putQueueItem(item);
  return { provisionalRef, item };
}

export async function enqueueDormResident(
  payload: Parameters<typeof createDormResident>[0],
): Promise<{ localResidentId: string; idempotencyKey: string; item: HospitalityMutation }> {
  const idempotencyKey = payload.clientIdempotencyKey || makeId('idem-dres');
  const localResidentId = makeId('offline-dres');
  const item: HospitalityMutation = {
    id: makeId('hq'),
    kind: 'create_dorm_resident',
    localResidentId,
    clientIdempotencyKey: idempotencyKey,
    label: `Resident: ${payload.name}`,
    payload: { ...payload, clientIdempotencyKey: idempotencyKey },
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
  };
  await putQueueItem(item);
  return { localResidentId, idempotencyKey, item };
}

export async function enqueueDormAllocation(
  payload: Parameters<typeof createDormAllocation>[0],
  label: string,
  localResidentId?: string | null,
): Promise<{ provisionalRef: string; item: HospitalityMutation }> {
  const idempotencyKey = payload.clientIdempotencyKey || makeId('idem-dalc');
  const provisionalRef = `OFF-DORM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const item: HospitalityMutation = {
    id: makeId('hq'),
    kind: 'create_dorm_allocation',
    provisionalRef,
    localResidentId: localResidentId ?? null,
    clientIdempotencyKey: idempotencyKey,
    label: `${provisionalRef} · ${label}`,
    payload: { ...payload, clientIdempotencyKey: idempotencyKey },
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
  };
  await putQueueItem(item);
  return { provisionalRef, item };
}

export async function flushHospitalityQueue(): Promise<HospitalityFlushSummary> {
  if (activeFlushPromise) return activeFlushPromise;

  activeFlushPromise = withCrossTabLock('nexestate-hospitality-flush', async () => {
    const queue = await listHospitalityQueue();
    const guestIdMap = new Map<string, string>();
    const residentIdMap = new Map<string, string>();

    let syncedCount = 0;
    let conflictCount = 0;
    let stoppedOnNetworkError = false;

    for (const item of queue) {
      if (item.status === 'conflict') {
        conflictCount += 1;
        continue;
      }
      if (stoppedOnNetworkError) break;

      await putQueueItem({ ...item, status: 'syncing', attempts: item.attempts + 1 });

      try {
        if (item.kind === 'create_lodge_guest') {
          const created = await createLodgeGuest(item.payload);
          guestIdMap.set(item.localGuestId, created.id);
          await rewriteDependentQueueItems(
            'guest',
            item.localGuestId,
            created.id,
          );
        } else if (item.kind === 'create_lodge_reservation') {
          const resolvedGuestId =
            (item.localGuestId && guestIdMap.get(item.localGuestId)) ||
            item.payload.guestId;
          const resolvedExtras = (item.payload.additionalGuestIds ?? []).map(
            (id) => guestIdMap.get(id) ?? id,
          );
          await createLodgeReservation({
            ...item.payload,
            guestId: resolvedGuestId,
            additionalGuestIds: resolvedExtras,
          });
        } else if (item.kind === 'check_in_lodge_reservation') {
          await checkInLodgeReservation(item.reservationId);
        } else if (item.kind === 'create_dorm_resident') {
          const created = await createDormResident(item.payload);
          residentIdMap.set(item.localResidentId, created.id);
          await rewriteDependentQueueItems(
            'resident',
            item.localResidentId,
            created.id,
          );
        } else if (item.kind === 'create_dorm_allocation') {
          const resolvedResidentId =
            (item.localResidentId && residentIdMap.get(item.localResidentId)) ||
            item.payload.residentId;
          await createDormAllocation({
            ...item.payload,
            residentId: resolvedResidentId,
          });
        } else if (item.kind === 'move_in_dorm_allocation') {
          await moveInDormAllocation(item.allocationId);
        }

        // Remove synced entry immediately (also clears any offline plaintext ID proof).
        await removeHospitalityQueueItem(item.id);
        syncedCount += 1;
      } catch (err: unknown) {
        if (isLikelyNetworkError(err)) {
          await putQueueItem({
            ...item,
            status: 'pending',
            attempts: item.attempts + 1,
            lastError: err instanceof Error ? err.message : 'Offline',
          });
          stoppedOnNetworkError = true;
        } else {
          await putQueueItem({
            ...item,
            status: 'conflict',
            attempts: item.attempts + 1,
            lastError:
              err instanceof Error ? err.message : 'Sync conflict — please review.',
          });
          conflictCount += 1;
        }
      }
    }

    const remaining = await listHospitalityQueue();
    return {
      syncedCount,
      conflictCount,
      remainingCount: remaining.length,
      stoppedOnNetworkError,
    };
  }).finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}

export function mergeById<T extends { id: string }>(
  existing: T[],
  delta: T[],
): T[] {
  if (delta.length === 0) return existing;
  const map = new Map<string, T>();
  for (const row of existing) map.set(row.id, row);
  for (const row of delta) map.set(row.id, row);
  return Array.from(map.values());
}

export type HospitalitySnapshot = {
  lodgeRooms?: LodgeRoom[];
  lodgeGuests?: LodgeGuest[];
  lodgeReservations?: LodgeReservation[];
  dormBeds?: DormBed[];
  dormResidents?: DormResident[];
  dormAllocations?: DormAllocation[];
};
