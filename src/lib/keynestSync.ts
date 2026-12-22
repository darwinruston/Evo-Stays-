import { Prisma } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { prisma } from "@/lib/prisma";
import { propertyDisplayName } from "@/lib/address";
import { notify, staffUserIds } from "@/lib/notify";
import { calendarDayKey, isDateOnly, toIsoDate } from "@/lib/schedule";
import {
  decryptKeynestKey,
  deleteCollectionCode,
  getKey,
  getStore,
  issueCollectionCode,
  KeynestError,
  listKeys,
  type KeynestKey,
  type KeynestStore,
} from "@/lib/keynest";

// Gives a cleaner their KeyNest collection code for a clean without anyone
// having to ask. A code is booked on the day of the clean, or from the late
// afternoon before, valid for that day, in the name of the cleaner it is
// assigned to. It is replaced if the clean moves day or goes to someone else,
// and cancelled with KeyNest if the clean is cancelled.

// From this hour on the day before, the next day's cleans get their code.
const FROM_HOUR_DAY_BEFORE = 17;
// After a failure, wait this long before asking KeyNest again for that clean.
const RETRY_MINUTES = 30;
// The office is only told a code could not be booked once the clean is this
// close (a key being out early in the morning is normal).
const TELL_OFFICE_HOURS_BEFORE = 2;

// When the cleaner is due: the time they gave, else the clean's own time, else
// midday for a clean with only a day.
function dueAt(clean: { plannedArrivalAt: Date | null; scheduledFor: Date | null }): Date | null {
  if (clean.plannedArrivalAt) return clean.plannedArrivalAt;
  if (!clean.scheduledFor) return null;
  if (!isDateOnly(clean.scheduledFor)) return clean.scheduledFor;
  const [y, m, d] = calendarDayKey(clean.scheduledFor).split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0);
}

export async function keynestKeyOf(organizationId: string): Promise<string | null> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { keynestApiKey: true } });
  return org?.keynestApiKey ? decryptKeynestKey(org.keynestApiKey) : null;
}

const cleanInclude = {
  property: { select: { keynestKeyId: true, nickname: true, name: true, address: true } },
  assignedTo: { select: { id: true, name: true } },
} as const;

type CleanForCode = NonNullable<Awaited<ReturnType<typeof loadClean>>>;
const loadClean = (db: ScopedPrismaClient, id: string) =>
  db.clean.findUnique({ where: { id }, include: cleanInclude });

// The day a clean falls on, from the start of it to the end of it.
function dayBounds(day: string): { from: Date; to: Date } {
  const [y, m, d] = day.split("-").map(Number);
  return { from: new Date(y, m - 1, d, 0, 0), to: new Date(y, m - 1, d, 23, 59) };
}

function hasFreshCode(clean: CleanForCode): boolean {
  return (
    !!clean.keynestCode &&
    clean.keynestCodeFor === clean.assignedToId &&
    !!clean.scheduledFor &&
    clean.keynestCodeDay === calendarDayKey(clean.scheduledFor)
  );
}

const clearCode = {
  keynestCode: null,
  keynestCodeLink: null,
  keynestCodeValidTo: null,
  keynestCodeFor: null,
  keynestCodeDay: null,
  keynestStore: Prisma.DbNull,
  keynestTriedAt: null,
  keynestError: null,
  keynestProblemNotifiedAt: null,
  keynestWaiting: false,
} as const;

// The key has not been put back in a KeyNest store yet, which is the normal
// state until the guest has dropped it off. Not an error to alarm anyone with.
class KeyNotBack extends KeynestError {
  constructor(status: string) {
    super(`The key has not been put back in KeyNest yet (${status || "status unknown"}).`, null);
  }
}

// Books a code for one clean and records it, or records why it could not be.
// Throws the KeynestError after recording it, so a caller can react (a wrong
// key means every other clean will fail the same way).
async function issueFor(
  db: ScopedPrismaClient,
  apiKey: string,
  clean: CleanForCode,
  now: Date,
  stores: Map<number, KeynestStore | null>,
): Promise<void> {
  const keyId = clean.property.keynestKeyId;
  if (!keyId || !clean.assignedTo || !clean.scheduledFor) return;
  const day = calendarDayKey(clean.scheduledFor);

  try {
    const key = await getKey(apiKey, keyId);
    if (!key) throw new KeynestError("KeyNest has no key with the ID saved on this property.", null);
    if (key.status !== "In Store") {
      throw new KeyNotBack(key.status);
    }

    const { from, to } = dayBounds(day);
    const code = await issueCollectionCode(apiKey, {
      keyId,
      userName: clean.assignedTo.name,
      validFrom: now > from ? now : from,
      validTo: to,
    });

    // Where to collect it from. Not worth failing for if it cannot be found.
    let store: KeynestStore | null = null;
    if (key.storeId !== null) {
      if (!stores.has(key.storeId)) stores.set(key.storeId, await getStore(apiKey, key.storeId).catch(() => null));
      store = stores.get(key.storeId) ?? null;
    }

    await db.clean.update({
      where: { id: clean.id },
      data: {
        keynestCode: code.code,
        keynestCodeLink: code.link,
        keynestCodeValidTo: code.validTo ?? to,
        keynestCodeFor: clean.assignedTo.id,
        keynestCodeDay: day,
        keynestStore: store ?? undefined,
        keynestTriedAt: now,
        keynestError: null,
        keynestWaiting: false,
      },
    });
    await notify(db, [
      {
        userId: clean.assignedTo.id,
        kind: "KEYNEST_CODE_READY",
        title: `KeyNest code ready: ${propertyDisplayName(clean.property)}`,
        body: "The key is in KeyNest. Open the clean to see your code and where to collect it.",
        href: `/cleaner/cleans/${clean.id}`,
      },
    ]);
  } catch (err) {
    const message = err instanceof KeynestError ? err.message : "Something went wrong getting the KeyNest code.";
    if (!(err instanceof KeynestError)) console.error("[keynest] issuing a code failed:", err);
    const due = dueAt(clean);
    const matters =
      toIsoDate(now) === day && !!due && due.getTime() - now.getTime() <= TELL_OFFICE_HOURS_BEFORE * 3_600_000;
    await db.clean.update({
      where: { id: clean.id },
      data: {
        keynestError: message,
        keynestWaiting: err instanceof KeyNotBack,
        keynestTriedAt: now,
        // Only the office is bothered once it matters, and only once.
        ...(matters && !clean.keynestProblemNotifiedAt ? { keynestProblemNotifiedAt: now } : {}),
      },
    });
    if (matters && !clean.keynestProblemNotifiedAt) {
      const staffIds = await staffUserIds(db);
      await notify(
        db,
        staffIds.map((userId) => ({
          userId,
          kind: "KEYNEST_PROBLEM" as const,
          title: `No KeyNest code yet: ${propertyDisplayName(clean.property)}`,
          body: `${clean.assignedTo!.name} has no code yet. ${message}`,
          href: `/admin/cleans/${clean.id}`,
        })),
      );
    }
    throw err;
  }
}

// Run on the scheduler's ten minute pass for a company that has connected
// KeyNest. Returns how many codes it booked.
//
// With a keyId (KeyNest has just said that key was put back) it only looks at
// cleans using that key, and does not wait out the retry gap.
export async function syncKeynestCodes(
  db: ScopedPrismaClient,
  organizationId: string,
  now = new Date(),
  keyId?: string,
): Promise<number> {
  const apiKey = await keynestKeyOf(organizationId);
  if (!apiKey) return 0;

  // 1. Codes that no longer fit: the clean was cancelled, moved to another
  // day, or given to someone else. Cancelled with KeyNest where it lets us.
  const withCode = keyId
    ? []
    : await db.clean.findMany({
        where: { keynestCode: { not: null }, status: { in: ["PENDING", "CANCELLED"] } },
        include: cleanInclude,
      });
  for (const clean of withCode) {
    if (clean.status === "PENDING" && hasFreshCode(clean) && clean.property.keynestKeyId) continue;
    await deleteCollectionCode(apiKey, clean.keynestCode!).catch(() => undefined);
    await db.clean.update({ where: { id: clean.id }, data: clearCode });
  }

  // 2. Cleans that are close enough and have none.
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
  const tomorrow = toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const candidates = await db.clean.findMany({
    where: {
      status: "PENDING",
      stayOn: { not: "ASK" },
      assignedToId: { not: null },
      property: { keynestKeyId: keyId ?? { not: null } },
      scheduledFor: { gte: startOfToday, lt: endOfTomorrow },
    },
    include: cleanInclude,
    orderBy: { scheduledFor: "asc" },
  });

  const stores = new Map<number, KeynestStore | null>();
  let issued = 0;
  for (const clean of candidates) {
    if (hasFreshCode(clean)) continue;
    const day = calendarDayKey(clean.scheduledFor!);
    if (day === tomorrow && now.getHours() < FROM_HOUR_DAY_BEFORE) continue;
    // A clean waiting for its key is looked at every pass, as the answer can change any minute.
    const gap = clean.keynestWaiting || keyId ? 0 : RETRY_MINUTES * 60_000;
    if (clean.keynestTriedAt && now.getTime() - clean.keynestTriedAt.getTime() < gap) continue;
    try {
      await issueFor(db, apiKey, clean, now, stores);
      issued++;
    } catch (err) {
      // The key itself is not accepted: no point asking for the rest.
      if (err instanceof KeynestError && err.status === 401) break;
    }
  }
  return issued;
}

// The office asking for a code for one clean now, without waiting for its time.
export async function requestKeynestCodeNow(
  db: ScopedPrismaClient,
  organizationId: string,
  cleanId: string,
): Promise<{ error: string } | void> {
  const apiKey = await keynestKeyOf(organizationId).catch((err) => err as Error);
  if (apiKey instanceof Error) return { error: apiKey.message };
  if (!apiKey) return { error: "KeyNest is not connected. Connect it in Settings." };

  const clean = await loadClean(db, cleanId);
  if (!clean) return { error: "That clean no longer exists." };
  if (clean.status !== "PENDING") return { error: "A code can only be booked for a clean that has not started." };
  if (!clean.property.keynestKeyId) return { error: "This property has no KeyNest key chosen. Choose one when editing the property." };
  if (!clean.assignedTo || !clean.scheduledFor) return { error: "Give the clean a cleaner and a day first." };
  if (hasFreshCode(clean)) return { error: "This clean already has a code." };

  if (clean.keynestCode) await deleteCollectionCode(apiKey, clean.keynestCode).catch(() => undefined);
  try {
    await issueFor(db, apiKey, clean, new Date(), new Map());
  } catch (err) {
    return { error: err instanceof KeynestError ? err.message : "Something went wrong getting the KeyNest code." };
  }
}

// For the property form's key picker: whether KeyNest is connected, and the
// keys the account has. A problem reaching KeyNest is returned, not thrown, so
// the form still opens.
export async function listKeynestKeys(
  organizationId: string,
): Promise<{ connected: boolean; keys: KeynestKey[]; error: string | null }> {
  try {
    const apiKey = await keynestKeyOf(organizationId);
    if (!apiKey) return { connected: false, keys: [], error: null };
    return { connected: true, keys: await listKeys(apiKey), error: null };
  } catch (err) {
    return {
      connected: true,
      keys: [],
      error: err instanceof KeynestError ? err.message : "Could not load the keys from KeyNest.",
    };
  }
}
