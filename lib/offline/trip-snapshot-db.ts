import type {
  FinalTripPlan,
  MemberSession,
  PlanVersionWithSnapshot,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

export type OfflineTripSnapshot = {
  tripId: string;
  final: FinalTripPlan;
  workspace: TripWorkspaceV04 | null;
  tasks?: TripTaskItem[];
  member?: MemberSession;
  versions?: PlanVersionWithSnapshot[];
  savedAt: string;
};

export type OfflinePendingMutation = {
  id: string;
  tripId: string;
  kind: "task_toggle" | "cost_draft";
  payload: Record<string, unknown>;
  createdAt: string;
};

const DB_NAME = "weekend-trip-offline-v1";
const DB_VERSION = 1;
const STORE_SNAPSHOTS = "snapshots";
const STORE_MUTATIONS = "pending_mutations";

function hasIndexedDb(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.indexedDB !== "undefined" &&
    window.indexedDB !== null
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "tripId" });
      }
      if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
        db.createObjectStore(STORE_MUTATIONS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 打开失败"));
  });
}

export async function savePublishedTripSnapshot(
  tripId: string,
  snapshot: Omit<OfflineTripSnapshot, "tripId">,
): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      tx.objectStore(STORE_SNAPSHOTS).put({
        tripId,
        ...snapshot,
      } satisfies OfflineTripSnapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadPublishedTripSnapshot(
  tripId: string,
): Promise<OfflineTripSnapshot | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await openDb();
    const record = await new Promise<OfflineTripSnapshot | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
        const req = tx.objectStore(STORE_SNAPSHOTS).get(tripId);
        req.onsuccess = () =>
          resolve((req.result as OfflineTripSnapshot | undefined) ?? null);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function listAllCachedTripSnapshots(): Promise<
  OfflineTripSnapshot[]
> {
  if (!hasIndexedDb()) return [];
  try {
    const db = await openDb();
    const rows = await new Promise<OfflineTripSnapshot[]>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
        const req = tx.objectStore(STORE_SNAPSHOTS).getAll();
        req.onsuccess = () =>
          resolve((req.result as OfflineTripSnapshot[] | undefined) ?? []);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return rows.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
  } catch {
    return [];
  }
}

export async function enqueueOfflineMutation(
  tripId: string,
  mutation: Omit<OfflinePendingMutation, "tripId">,
): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MUTATIONS, "readwrite");
      tx.objectStore(STORE_MUTATIONS).put({
        tripId,
        ...mutation,
      } satisfies OfflinePendingMutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function listOfflineMutations(
  tripId?: string,
): Promise<OfflinePendingMutation[]> {
  if (!hasIndexedDb()) return [];
  try {
    const db = await openDb();
    const rows = await new Promise<OfflinePendingMutation[]>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_MUTATIONS, "readonly");
        const req = tx.objectStore(STORE_MUTATIONS).getAll();
        req.onsuccess = () =>
          resolve((req.result as OfflinePendingMutation[] | undefined) ?? []);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return tripId ? rows.filter((r) => r.tripId === tripId) : rows;
  } catch {
    return [];
  }
}

export async function clearOfflineMutation(id: string): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MUTATIONS, "readwrite");
      tx.objectStore(STORE_MUTATIONS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore in restricted WebView environments.
  }
}
