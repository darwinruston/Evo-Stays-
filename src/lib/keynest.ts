import { decrypt, encrypt } from "@/lib/encryption";

// KeyNest's own API (https://api.keynest.com, "KeyNest API V3"): physical keys
// kept in KeyNest stores, collected with a code. Each company uses its own API
// key, which is kept encrypted on the company record and never shown again.
//
// KeyNest allows 25 requests a minute for a key, so calls are spaced out.

const BASE_URL = process.env.KEYNEST_BASE_URL ?? "https://api.keynest.com/api/v3";
const MIN_GAP_MS = Number(process.env.KEYNEST_MIN_GAP_MS ?? 2500);
const TIMEOUT_MS = 20_000;

export class KeynestError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

export function encryptKeynestKey(apiKey: string): string {
  return encrypt(apiKey);
}

export function decryptKeynestKey(stored: string): string {
  try {
    return decrypt(stored);
  } catch {
    throw new KeynestError("Couldn't read the stored KeyNest key. Connect KeyNest again in Settings.", null);
  }
}

// One request at a time per key, at least MIN_GAP_MS apart.
const nextAllowed = new Map<string, number>();
async function spaced(apiKey: string): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextAllowed.get(apiKey) ?? 0);
  nextAllowed.set(apiKey, at + MIN_GAP_MS);
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

// What every KeyNest reply is wrapped in.
type Envelope<T> = {
  ResponseCode?: string;
  Status?: string;
  ResponseMessage?: string;
  ResponsePacket?: T | null;
  Errors?: string[] | null;
};

async function call<T>(apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  await spaced(apiKey);
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { ApiKey: apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new KeynestError("Could not reach KeyNest.", null);
  }

  let envelope: Envelope<T> | null = null;
  try {
    envelope = (await res.json()) as Envelope<T>;
  } catch {
    // Not JSON: handled below by status.
  }
  const ok = res.ok && (envelope?.Status === undefined || envelope.Status === "Success");
  if (!ok) {
    if (res.status === 401) throw new KeynestError("KeyNest did not accept the API key.", 401);
    if (res.status === 429) throw new KeynestError("KeyNest is busy. Trying again shortly.", 429);
    const reason = [envelope?.ResponseMessage, ...(envelope?.Errors ?? [])].filter(Boolean).join(": ");
    throw new KeynestError(reason || `KeyNest refused the request (${res.status}).`, res.status);
  }
  return (envelope?.ResponsePacket ?? ({} as T)) as T;
}

export type KeynestKey = {
  id: string;
  name: string;
  status: string;
  storeId: number | null;
};

type RawKey = { KeyId: string | number; KeyName?: string | null; StatusType?: string | null; CurrentOrLastStoreID?: number | null };
const toKey = (k: RawKey): KeynestKey => ({
  id: String(k.KeyId),
  name: k.KeyName?.trim() || String(k.KeyId),
  status: k.StatusType ?? "",
  storeId: k.CurrentOrLastStoreID ?? null,
});

// Every key the account has registered.
export async function listKeys(apiKey: string): Promise<KeynestKey[]> {
  const packet = await call<{ KeyList?: RawKey[] }>(apiKey, "GET", "/Keys");
  return (packet.KeyList ?? []).map(toKey).sort((a, b) => a.name.localeCompare(b.name));
}

// One key, with where it is now.
export async function getKey(apiKey: string, keyId: string): Promise<KeynestKey | null> {
  const packet = await call<{ KeyList?: RawKey[] }>(apiKey, "GET", `/Keys/${encodeURIComponent(keyId)}`);
  const [key] = packet.KeyList ?? [];
  return key ? toKey(key) : null;
}

export type KeynestStore = { name: string; address: string; hours: string };

export async function getStore(apiKey: string, storeId: number): Promise<KeynestStore | null> {
  const packet = await call<{
    StoreList?: { StoreName?: string; StoreStreetAddress?: string; StoreTime?: string }[];
  }>(apiKey, "GET", `/KeyNests?StoreId=${storeId}`);
  const [store] = packet.StoreList ?? [];
  if (!store?.StoreName) return null;
  return { name: store.StoreName, address: store.StoreStreetAddress ?? "", hours: store.StoreTime ?? "" };
}

export type CollectionCode = { code: string; validTo: Date | null; link: string | null };

// "2026-12-22T09:30:00": the time as the server's clock shows it, which is how
// KeyNest's own examples write it.
function localStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
}

// Books a one-use collection code for a key, valid between the two times. With
// no store given, KeyNest uses the store the key was last dropped at.
export async function issueCollectionCode(
  apiKey: string,
  options: { keyId: string; storeId?: number | null; userName: string; validFrom: Date; validTo: Date },
): Promise<CollectionCode> {
  const packet = await call<{
    CollectionCode?: string | number;
    ValidTo?: string | null;
    CollectionCodeMagicLink?: string | null;
    AccessLin?: string | null;
    AccessLink?: string | null;
  }>(apiKey, "POST", "/Codes/CollectionCode/LOC01", {
    KeyId: options.keyId,
    ...(options.storeId ? { StoreId: options.storeId } : {}),
    ExpectedCollectionUserName: options.userName,
    IsPermanentCode: false,
    ValidFrom: localStamp(options.validFrom),
    ValidTo: localStamp(options.validTo),
  });
  if (packet.CollectionCode === undefined || packet.CollectionCode === null || packet.CollectionCode === "") {
    throw new KeynestError("KeyNest did not send back a code.", null);
  }
  const validTo = packet.ValidTo ? new Date(packet.ValidTo) : null;
  return {
    code: String(packet.CollectionCode),
    // KeyNest writes ValidTo with its own offset. An unreadable one is ignored.
    validTo: validTo && !Number.isNaN(validTo.getTime()) ? validTo : null,
    link: packet.CollectionCodeMagicLink ?? packet.AccessLink ?? packet.AccessLin ?? null,
  };
}

export async function deleteCollectionCode(apiKey: string, code: string): Promise<void> {
  await call(apiKey, "DELETE", `/Codes/CollectionCode/${encodeURIComponent(code)}`);
}
