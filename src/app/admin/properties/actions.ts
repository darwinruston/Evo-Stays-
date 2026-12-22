"use server";

import { ACCESS_CODE_LABELS, ACCESS_CODE_MAX } from "@/lib/accessOptions";
import { photoProblem } from "@/lib/imageTypes";
import { stockCanBeAdded, stockNeeds, stockNeedsLabel } from "@/lib/stockNeeds";
import { afterStockSetupPath, stockSetupPath } from "@/lib/stockSetup";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma, PropertyManagement, PropertyType } from "@prisma/client";
import { prisma, type ScopedPrismaClient } from "@/lib/prisma";
import { correctionsForSome, correctionsFrom } from "@/lib/amenities";
import { syncAmenities } from "@/lib/pms/sync";
import { areaName, followRenamedAreas, listAreas } from "@/lib/areas";
import { requireStaff } from "@/lib/authz";
import {
  buildInventory,
  INVENTORY_CUSTOM_MAX,
  INVENTORY_NAME_MAX,
  INVENTORY_QUANTITY_MAX,
  INVENTORY_ROOMS,
} from "@/lib/inventory";
import { assertModule } from "@/lib/modules";
import type { ActionResult } from "@/lib/actionResult";
import { savePropertyPhotos, PMS_PHOTOS_MAX, savePmsPhotos } from "@/lib/uploads";
import { bandToDb, isStockLevelBand } from "@/lib/stock";
import { syncCalendarFeed } from "@/lib/icalSync";
import { syncPmsListing } from "@/lib/pms/sync";
import { getPmsAdapter } from "@/lib/pms/registry";
import { decryptPmsCredentials } from "@/lib/pms/credentials";
import { propertyDisplayName } from "@/lib/address";
import { logAudit } from "@/lib/audit";
import { CHECKLIST_ROOM_MAX, CHECKLIST_TEXT_MAX, normaliseRoom } from "@/lib/cleaningChecklist";
import { QUESTION_MAX, QUESTIONS_PER_PROPERTY_MAX } from "@/lib/propertyQuestions";
import { addWelcomeItemRecord, removeWelcomeItemRecord, setWelcomeItemLevelRecord } from "@/lib/welcomePackRecords";
import {
  SAFETY_INTERVAL_MAX_MONTHS,
  SAFETY_NOTE_MAX,
  SAFETY_TITLE_MAX,
  dueDateFor,
  defaultIntervalFor,
  isManagement,
  templateByKey,
  templatesFor,
} from "@/lib/safetyChecks";
import { formatDateOnly, parseDateOnly, todayDateOnly } from "@/lib/dateOnly";
import {
  checkDocumentFiles,
  deleteSafetyDocumentFiles,
  pickedFiles,
  saveSafetyDocuments,
} from "@/lib/safetyDocuments";
import { closeSafetyTasks } from "@/lib/safetyTasks";

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

// Counts (bedrooms, sleeps) are optional; anything non-numeric or negative
// is stored as NULL rather than silently becoming 0.
function int(formData: FormData, key: string): number | null {
  const raw = str(formData, key);
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function hours(formData: FormData, key: string): number | null {
  const raw = str(formData, key);
  if (raw === null) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// "HH:MM" from an <input type="time">, re-checked rather than trusted --
// src/lib/turnover.ts parses this straight into a deadline, so a malformed
// value must be stored as NULL (unknown) instead.
function timeOfDay(formData: FormData, key: string): string | null {
  const raw = str(formData, key);
  return raw !== null && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : null;
}

function accessOptions(formData: FormData): string[] {
  return formData.getAll("accessOptions").filter((v): v is string => typeof v === "string");
}

// Validated against the enum rather than cast, so a hand-crafted POST can't
// put an arbitrary string in the column.
// Only for the ways in that are ticked: unticking one forgets its code.
function accessCodes(formData: FormData): Record<string, string> {
  const codes: Record<string, string> = {};
  for (const option of accessOptions(formData)) {
    if (!ACCESS_CODE_LABELS[option]) continue;
    const code = str(formData, `accessCode_${option}`);
    if (code) codes[option] = code.slice(0, ACCESS_CODE_MAX);
  }
  return codes;
}

// The KeyNest key a property uses, only while KeyNest is ticked as a way in.
// Left as it was (undefined) when the form had no picker, which is the case
// while KeyNest is not connected.
function keynestKeyId(formData: FormData): string | null | undefined {
  if (!accessOptions(formData).includes("KEY_NEST")) return null;
  if (!formData.has("keynestKeyId")) return undefined;
  const id = str(formData, "keynestKeyId");
  return id ? id.slice(0, 64) : null;
}

function propertyType(formData: FormData): PropertyType {
  const raw = str(formData, "type");
  const values = Object.values(PropertyType) as string[];
  return raw !== null && values.includes(raw) ? (raw as PropertyType) : PropertyType.APARTMENT;
}

// Validated rather than cast, like propertyType. Short let when missing or
// unrecognised, which is what a property was before this was asked.
function propertyManagement(formData: FormData): PropertyManagement {
  const raw = str(formData, "management");
  return isManagement(raw) ? raw : PropertyManagement.SHORT_LET;
}

function photoFiles(formData: FormData): File[] {
  return formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
}

// Keeps exactly one primary image per property: used after uploads and
// deletions so a property with photos always has a cover shot.
async function ensurePrimary(db: ScopedPrismaClient, propertyId: string) {
  const images = await db.propertyImage.findMany({
    where: { propertyId },
    orderBy: { createdAt: "asc" },
    select: { id: true, isPrimary: true },
  });
  if (images.length === 0) return;
  if (images.some((i) => i.isPrimary)) return;
  await db.propertyImage.update({
    where: { id: images[0].id },
    data: { isPrimary: true },
  });
}

export async function createProperty(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const clientId = str(formData, "clientId");
  const address = str(formData, "address");
  if (!clientId) return { error: "Choose a client." };
  if (!address) return { error: "Enter an address." };
  const files = photoFiles(formData);
  const problem = photoProblem(files);
  if (problem) return { error: problem };

  const property = await db.property.create({
    data: {
      organizationId: session.user.organizationId,
      clientId,
      address,
      area: areaName(formData.get("area"), await listAreas(db)),
      name: str(formData, "name"),
      nickname: str(formData, "nickname"),
      type: propertyType(formData),
      management: propertyManagement(formData),
      bedrooms: int(formData, "bedrooms"),
      bathrooms: int(formData, "bathrooms"),
      maxOccupancy: int(formData, "maxOccupancy"),
      sofaBedSleeps: int(formData, "sofaBedSleeps"),
      checkInTime: timeOfDay(formData, "checkInTime"),
      accessOptions: accessOptions(formData),
      accessCodes: accessCodes(formData),
      keynestKeyId: keynestKeyId(formData),
      accessNotes: str(formData, "accessNotes"),
      notes: str(formData, "notes"),
      ...linenCompanyField(formData),
    },
  });

  if (files.length > 0) {
    const paths = await savePropertyPhotos(property.id, files);
    await db.propertyImage.createMany({
      data: paths.map((path) => ({
        organizationId: session.user.organizationId,
        propertyId: property.id,
        path,
      })),
    });
    await ensurePrimary(db, property.id);
  }

  // The layout too: a new area adds a button to the bar.
  revalidatePath("/admin", "layout");
  redirect((await stockSetupPath(db, session.user.organizationId, [property.id])) ?? `/admin/properties/${property.id}`);
}

// Only touched when the form actually offered the choice (it's left out when
// the company doesn't use laundry), so saving a property from a form without
// it never clears an existing linen company.
function linenCompanyField(formData: FormData): { laundryFacilityId?: string | null } {
  return formData.has("laundryFacilityId") ? { laundryFacilityId: str(formData, "laundryFacilityId") } : {};
}

export async function updateProperty(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const address = str(formData, "address");
  if (!address) return { error: "Enter an address." };

  // A changed address has to be found on the map again (see geocodeAddress):
  // the stored position belongs to the old one.
  const before = await db.property.findUnique({ where: { id }, select: { address: true, area: true } });

  const property = await db.property.update({
    where: { id },
    data: {
      address,
      ...(before && before.address !== address ? { latitude: null, longitude: null } : {}),
      ...linenCompanyField(formData),
      // Left as it is when the form didn't offer the box. Matched against the
      // other properties' spellings, so its own capitals can be corrected.
      ...(formData.has("area") ? { area: areaName(formData.get("area"), await listAreas(db, { id: { not: id } })) } : {}),
      name: str(formData, "name"),
      nickname: str(formData, "nickname"),
      type: propertyType(formData),
      // Left as it is when the form didn't offer the choice.
      ...(formData.has("management") ? { management: propertyManagement(formData) } : {}),
      bedrooms: int(formData, "bedrooms"),
      bathrooms: int(formData, "bathrooms"),
      maxOccupancy: int(formData, "maxOccupancy"),
      sofaBedSleeps: int(formData, "sofaBedSleeps"),
      checkInTime: timeOfDay(formData, "checkInTime"),
      accessOptions: accessOptions(formData),
      accessCodes: accessCodes(formData),
      keynestKeyId: keynestKeyId(formData),
      accessNotes: str(formData, "accessNotes"),
      notes: str(formData, "notes"),
    },
  });

  if (before) await followRenamedAreas(db, [before.area], property.area);

  // One line for the whole edit rather than a field-by-field diff -- this
  // app doesn't have generic diffing anywhere else, and "who touched this
  // and when" already answers the question an audit trail is for.
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: id,
    summary: "Details updated",
  });

  revalidatePath("/admin", "layout");
  revalidatePath(`/admin/clients/${property.clientId}`);
  redirect(`/admin/properties/${id}`);
}

export async function deleteProperty(id: string) {
  const { session, db } = await requireStaff();

  const property = await db.property.delete({ where: { id } });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: id,
    summary: `Deleted: ${propertyDisplayName(property)}`,
  });

  revalidatePath("/admin/properties");
  revalidatePath(`/admin/clients/${property.clientId}`);
  redirect("/admin/properties");
}

export async function addPropertyPhotos(id: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const files = photoFiles(formData);
  if (files.length === 0) return { error: "Choose at least one photo." };
  const problem = photoProblem(files);
  if (problem) return { error: problem };

  const paths = await savePropertyPhotos(id, files);
  await db.propertyImage.createMany({
    data: paths.map((path) => ({ organizationId: session.user.organizationId, propertyId: id, path })),
  });
  await ensurePrimary(db, id);

  revalidatePath(`/admin/properties/${id}`);
}

// Pulls every photo this property's listing shows from its connected PMS, on
// demand. Anything the property already has (the cover photo from the import,
// or a photo added by hand) is skipped, so it is safe to press again after the
// listing changes. New photos go in the listing's order, and the first becomes
// the cover only if the property has none, so this cannot replace a photo
// staff already chose.
export async function fetchPropertyPmsPhotos(id: string): Promise<ActionResult | { notice: string }> {
  const { session, db } = await requireStaff();

  const property = await db.property.findUniqueOrThrow({
    where: { id },
    select: {
      pmsListingId: true,
      images: { select: { path: true } },
      client: { select: { pmsProvider: true, pmsCredentials: true } },
    },
  });
  if (!property.pmsListingId) {
    return { error: "This property isn't linked to a PMS listing." };
  }
  if (!property.client.pmsProvider || !property.client.pmsCredentials) {
    return { error: "No PMS connected on this client." };
  }

  const adapter = getPmsAdapter(property.client.pmsProvider);
  if (!adapter.fetchPhotoUrls) {
    return { error: `${adapter.displayName} doesn't support fetching photos yet.` };
  }

  const credentials = decryptPmsCredentials(property.client.pmsCredentials);
  const urls = await adapter.fetchPhotoUrls(credentials, property.pmsListingId);
  if (!urls || urls.length === 0) {
    return { error: `${adapter.displayName} doesn't have any photos for this listing.` };
  }

  // The downloads are the one step here that can fail for reasons outside the
  // app (the PMS's image host, the network). The detail goes to the server
  // log; the person gets something they can act on.
  let result: Awaited<ReturnType<typeof savePmsPhotos>>;
  try {
    result = await savePmsPhotos(id, urls.slice(0, PMS_PHOTOS_MAX), property.images.map((i) => i.path));
  } catch (err) {
    console.error("[fetchPropertyPmsPhotos] download failed:", err);
    return { error: `Couldn't download the photos from ${adapter.displayName}. Try again shortly.` };
  }

  // One at a time, in order, so they are kept in the listing's order.
  for (const photoPath of result.saved) {
    await db.propertyImage.create({
      data: { organizationId: session.user.organizationId, propertyId: id, path: photoPath, isPrimary: false },
    });
  }
  await ensurePrimary(db, id);

  revalidatePath(`/admin/properties/${id}`);
  revalidatePath("/admin/properties");

  const plural = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;
  const skipped = [
    result.alreadyHad > 0 ? `${result.alreadyHad} already here` : null,
    result.failed > 0 ? `${result.failed} could not be downloaded` : null,
    urls.length > PMS_PHOTOS_MAX ? `only the first ${PMS_PHOTOS_MAX} taken` : null,
  ].filter(Boolean);
  const detail = skipped.length > 0 ? ` (${skipped.join(", ")})` : "";
  if (result.saved.length === 0) {
    return result.failed > 0 && result.alreadyHad === 0
      ? { error: `Couldn't download the photos from ${adapter.displayName}. Try again shortly.` }
      : { notice: `Nothing new: every photo on the listing is already here${detail}.` };
  }
  return { notice: `Added ${plural(result.saved.length)}${detail}.` };
}

export async function setPrimaryPhoto(propertyId: string, imageId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  // Scoped to the property so a stray image id can't repoint another
  // property's cover shot.
  const image = await db.propertyImage.findFirst({
    where: { id: imageId, propertyId },
    select: { id: true },
  });
  if (!image) return { error: "That photo has already gone. Refresh the page." };

  // Needs the two writes atomic with each other (never leave two photos, or
  // none, marked primary) -- the scoped `db` extension can't provide a real
  // interactive transaction (see the matching comment in
  // admin/invoices/actions.ts's adjustInvoiceLineHours), so this uses the
  // raw client's own $transaction, setting the RLS session variable by hand.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.propertyImage.updateMany({ where: { propertyId }, data: { isPrimary: false } });
    await tx.propertyImage.update({ where: { id: image.id }, data: { isPrimary: true } });
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function deletePropertyPhoto(propertyId: string, imageId: string): Promise<ActionResult> {
  const { db } = await requireStaff();

  const image = await db.propertyImage.findFirst({
    where: { id: imageId, propertyId },
    select: { id: true },
  });
  if (!image) return { error: "That photo has already gone. Refresh the page." };

  // Row only -- the file is left on disk, the same tradeoff the sibling app
  // accepts for local dev storage.
  await db.propertyImage.delete({ where: { id: image.id } });
  await ensurePrimary(db, propertyId);

  revalidatePath(`/admin/properties/${propertyId}`);
}

// Adds an item to this property's stock list with a starting level -- no
// par, no count, just what's on the shelf right now as best guessed (staff
// can correct it immediately with the same toggle used everywhere else).
export async function addPropertyStockLevel(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const stockItemId = str(formData, "stockItemId");
  const band = formData.get("band");
  if (!stockItemId) return { error: "Pick an item" };
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level" };

  const existing = await db.propertyStockLevel.findUnique({
    where: { propertyId_stockItemId: { propertyId, stockItemId } },
  });
  if (existing) return { error: "That item is already configured on this property" };

  const [item, property] = await Promise.all([
    db.stockItem.findUnique({ where: { id: stockItemId }, select: { name: true } }),
    db.property.findUnique({ where: { id: propertyId } }),
  ]);
  if (!item || !property) return { error: "Pick an item" };
  if (!stockCanBeAdded(item.name, property)) {
    return { error: `Tick ${stockNeedsLabel(item.name)} under Amenities before adding that here.` };
  }

  await db.propertyStockLevel.create({
    data: { organizationId: session.user.organizationId, propertyId, stockItemId, band: bandToDb(band) },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/stock");
}

// Puts every active item in the stock list on this property in one go, for a
// new property that holds the lot. Items already on it are left as they are
// (their current level is never reset). They all start at the level chosen,
// which the cleaners correct on their first visit like any other.
export async function addAllPropertyStock(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  await assertModule(session.user.organizationId, "stock");

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level" };

  const property = await db.property.findUnique({ where: { id: propertyId } });
  if (!property) return { error: "Property not found" };

  const [items, existing] = await Promise.all([
    db.stockItem.findMany({ where: { active: true }, select: { id: true, name: true } }),
    db.propertyStockLevel.findMany({ where: { propertyId }, select: { stockItemId: true } }),
  ]);
  const have = new Set(existing.map((l) => l.stockItemId));
  const missing = items.filter((i) => !have.has(i.id) && stockCanBeAdded(i.name, property));
  if (missing.length === 0) return { error: "There is nothing left that can be added to this property" };

  await db.propertyStockLevel.createMany({
    data: missing.map((i) => ({
      organizationId: session.user.organizationId,
      propertyId,
      stockItemId: i.id,
      band: bandToDb(band),
    })),
    skipDuplicates: true,
  });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/stock");
}

// "Yes" to adding the relevant stock items to newly added or imported
// properties. The boxes ticked there are kept as the property's amenities too.
export async function addStockToNewProperties(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  await assertModule(session.user.organizationId, "stock");

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level." };
  const chosen = new Set(formData.getAll("propertyId").map(String));
  if (chosen.size === 0) return { error: "Tick at least one property, or choose Not now." };

  const [shown, items] = await Promise.all([
    db.property.findMany({
      where: { id: { in: formData.getAll("shownId").map(String) } },
      include: { stockLevels: { select: { stockItemId: true } } },
    }),
    db.stockItem.findMany({ where: { active: true }, select: { id: true, name: true } }),
  ]);

  let changed = 0;
  for (const property of shown.filter((p) => chosen.has(p.id))) {
    const have = new Set(property.stockLevels.map((l) => l.stockItemId));
    const missing = items.filter((i) => !have.has(i.id));
    // Only what this property was asked about, so nothing else is answered for it.
    const asked = new Set(missing.flatMap((i) => stockNeeds(i.name).map((a) => a.id)));
    const corrections = correctionsForSome(property, asked, new Set(formData.getAll(`amenity-${property.id}`).map(String)));
    await db.property.update({ where: { id: property.id }, data: corrections });

    const wanted = missing.filter((i) => stockCanBeAdded(i.name, { ...property, ...corrections }));
    if (wanted.length === 0) continue;
    await db.propertyStockLevel.createMany({
      data: wanted.map((i) => ({
        organizationId: session.user.organizationId,
        propertyId: property.id,
        stockItemId: i.id,
        band: bandToDb(band),
      })),
      skipDuplicates: true,
    });
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Property",
      entityId: property.id,
      summary: `Added ${wanted.length} stock ${wanted.length === 1 ? "item" : "items"} to ${propertyDisplayName(property)}`,
    });
    changed += 1;
  }

  revalidatePath("/admin/properties", "layout");
  revalidatePath("/admin/stock");
  revalidatePath("/admin/stock-items");
  redirect(afterStockSetupPath(shown, changed));
}

// Sets the level directly -- for a delivery that arrived outside a clean, or
// noticing something's run low between visits, without needing a turnover to
// happen first. Same High/Medium/Low/None as a cleaner picks -- see
// recordStockLevel in src/app/cleaner/actions.ts for the same pattern.
// Unlike that one, this doesn't create a StockUsageLog row: it's a standing
// correction, not something that happened during a specific visit.
export async function setPropertyStockLevel(propertyId: string, levelId: string, formData: FormData): Promise<ActionResult> {
  const { db } = await requireStaff();

  const level = await db.propertyStockLevel.findFirst({
    where: { id: levelId, propertyId },
  });
  if (!level) return { error: "That item is no longer on this property. Refresh the page." };

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level." };

  await db.propertyStockLevel.update({ where: { id: level.id }, data: { band: bandToDb(band) } });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/stock");
}

// The minimum-hours toggle: an empty field turns it off (invoices bill
// actual check-in/check-out time only), a value turns it on. There's no
// separate checkbox -- the field itself being set or not is the toggle,
// same pattern as par being left blank on the stock item form.
export async function updatePropertyMinBillableHours(propertyId: string, formData: FormData) {
  const { db } = await requireStaff();

  await db.property.update({
    where: { id: propertyId },
    data: { minBillableHours: hours(formData, "minBillableHours") },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function removePropertyStockLevel(propertyId: string, levelId: string): Promise<ActionResult> {
  const { db } = await requireStaff();

  const level = await db.propertyStockLevel.findFirst({
    where: { id: levelId, propertyId },
    select: { id: true },
  });
  if (!level) return { error: "That item is no longer on this property. Refresh the page." };

  // The usage history (StockUsageLog) stays -- it's a record of what was
  // physically counted on real visits, independent of whether the property
  // still tracks that item's par level today.
  await db.propertyStockLevel.delete({ where: { id: level.id } });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/stock");
}

// The sync-horizon toggle: an empty field turns it off (sync creates a
// clean for every booking in the feed, however far out), a value turns it
// on -- same "blank field is the toggle" pattern as minBillableHours above.
// Applies to every calendar feed on this property, not one at a time, since
// a property listed on several platforms wants one consistent lookahead.
export async function updatePropertySyncHorizon(propertyId: string, formData: FormData) {
  const { db } = await requireStaff();

  await db.property.update({
    where: { id: propertyId },
    data: { syncHorizonDays: int(formData, "syncHorizonDays") },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

// One feed per platform a property is listed on -- Airbnb and Vrbo each
// publish their own separate iCal URL for the same physical unit, so this
// isn't a one-per-property field.
export async function addPropertyCalendarFeed(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const label = str(formData, "label");
  const url = str(formData, "url");
  if (!label) return { error: "Enter a name for the calendar." };
  if (!url) return { error: "Paste in the calendar link." };

  await db.propertyCalendarFeed.create({
    data: { organizationId: session.user.organizationId, propertyId, label, url },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function removePropertyCalendarFeed(propertyId: string, feedId: string): Promise<ActionResult> {
  const { db } = await requireStaff();

  const feed = await db.propertyCalendarFeed.findFirst({
    where: { id: feedId, propertyId },
    select: { id: true },
  });
  if (!feed) return { error: "That calendar has already been removed. Refresh the page." };

  // Its SyncedBookingEvents cascade with it; the Cleans they produced stay
  // put (cleanId just goes back to unlinked) -- deleting a feed shouldn't
  // delete real scheduled work.
  await db.propertyCalendarFeed.delete({ where: { id: feed.id } });

  revalidatePath(`/admin/properties/${propertyId}`);
}

// "Sync now" -- see src/lib/icalSync.ts. Never throws; a fetch/parse failure
// is recorded on the feed itself (lastSyncError) for the property page to
// show, so there's nothing here to catch.
export async function syncPropertyCalendarFeed(propertyId: string, feedId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const feed = await db.propertyCalendarFeed.findFirst({
    where: { id: feedId, propertyId },
    select: { id: true },
  });
  if (!feed) return { error: "That calendar has already been removed. Refresh the page." };

  await syncCalendarFeed(db, feed.id, session.user.id);

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
}

// The PMS listing toggle: blank clears it, same "blank field is the toggle"
// convention as updatePropertySyncHorizon/updatePropertyMinBillableHours. A
// listing already aggregates every channel for one physical unit, so unlike
// calendar feeds this is a single field, not a one-to-many list -- see
// pmsListingId's @unique in schema.prisma. pmsProvider is stamped here too
// (denormalised from the property's own client), not left for the client's
// value to be joined through on every later read -- see the comment on
// Property.pmsProvider in schema.prisma for why that denormalisation is
// load-bearing, not just a convenience.
export async function updatePropertyPmsListingId(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const pmsListingId = str(formData, "pmsListingId");

  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { client: { select: { pmsProvider: true } } },
  });
  if (pmsListingId !== null && !property.client.pmsProvider) {
    return { error: "Connect a booking system on this property's client before linking a listing." };
  }

  try {
    await db.property.update({
      where: { id: propertyId },
      // str(), not int() -- real listing ids from several of these
      // providers run well past what a JS number (or a 32-bit column) can
      // hold without rounding, so this is stored and handled as an opaque
      // string throughout, never parsed as a number. See pmsListingId's
      // comment in schema.prisma.
      data: { pmsListingId, pmsProvider: pmsListingId === null ? null : property.client.pmsProvider },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { error: "That listing is already linked to another property." };
    }
    throw err;
  }

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: propertyId,
    summary: pmsListingId ? `PMS listing linked (#${pmsListingId})` : "PMS listing unlinked",
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function removePropertyPmsListing(propertyId: string) {
  const { session, db } = await requireStaff();

  await db.property.update({
    where: { id: propertyId },
    data: { pmsProvider: null, pmsListingId: null, pmsLastSyncedAt: null, pmsLastSyncError: null },
  });

  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: propertyId,
    summary: "PMS listing unlinked",
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

// "Sync now" -- see src/lib/pms/sync.ts. Never throws; a failure is
// recorded on the property itself (pmsLastSyncError) for the page to show,
// so there's nothing here to catch.
export async function syncPropertyPmsListing(propertyId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const property = await db.property.findFirst({
    where: { id: propertyId },
    select: { id: true, pmsListingId: true },
  });
  if (!property) return { error: "That property no longer exists." };
  if (property.pmsListingId === null) return { error: "Link a listing to this property first." };

  await syncPmsListing(db, propertyId, session.user.id);

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/cleans");
  revalidatePath("/cleaner");
}

// A property-specific checklist line, added on top of the standard list
// (see PropertyChecklistItem in schema.prisma). The room is normalised so
// "kitchen" joins the standard Kitchen card instead of starting another.
export async function addPropertyChecklistItem(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const rawRoom = str(formData, "room");
  const text = str(formData, "text");
  if (!rawRoom) return { error: "Say which room it's in." };
  if (!text) return { error: "Say what needs doing." };
  // normaliseRoom already snaps to a standard room's spelling; this does the
  // same for a custom room the property already uses, so "hot tub" after
  // "Hot Tub" joins that card rather than listing the room twice.
  const normalised = normaliseRoom(rawRoom);
  const existingRooms = await db.propertyChecklistItem.findMany({
    where: { propertyId },
    select: { room: true },
    distinct: ["room"],
  });
  const room =
    existingRooms.find((r) => r.room.toLowerCase() === normalised.toLowerCase())?.room ?? normalised;
  if (room.length > CHECKLIST_ROOM_MAX) return { error: `Keep the room name under ${CHECKLIST_ROOM_MAX} characters.` };
  if (text.length > CHECKLIST_TEXT_MAX) return { error: `Keep the item under ${CHECKLIST_TEXT_MAX} characters.` };

  await db.propertyChecklistItem.create({
    data: { organizationId: session.user.organizationId, propertyId, room, text },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

export async function removePropertyChecklistItem(propertyId: string, itemId: string) {
  const { db } = await requireStaff();

  // Scoped to the property so a crafted POST can't remove another
  // property's item through this one's page.
  await db.propertyChecklistItem.deleteMany({ where: { id: itemId, propertyId } });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

// The office's changes to a property's welcome pack (cleaners have their own, in
// src/app/cleaner/actions.ts).
export async function addWelcomeItem(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  const who = { organizationId: session.user.organizationId, actorId: session.user.id, propertyId };
  const result = await addWelcomeItemRecord(db, who, formData);
  if (result) return result;

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

export async function removeWelcomeItem(propertyId: string, itemId: string) {
  const { session, db } = await requireStaff();
  await removeWelcomeItemRecord(db, { organizationId: session.user.organizationId, actorId: session.user.id, propertyId }, itemId);

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

export async function setWelcomeLevel(propertyId: string, itemId: string, formData: FormData): Promise<ActionResult> {
  const { db } = await requireStaff();
  const result = await setWelcomeItemLevelRecord(db, propertyId, itemId, formData);
  if (result) return result;

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}

// An extra yes or no question this property asks its cleaner at check-out (see
// PropertyQuestion in schema.prisma).
export async function addPropertyQuestion(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const text = str(formData, "text");
  if (!text) return { error: "Write the question." };
  if (text.length > QUESTION_MAX) return { error: `Keep the question under ${QUESTION_MAX} characters.` };

  const property = await db.property.findFirst({ where: { id: propertyId }, select: { id: true } });
  if (!property) return { error: "That property no longer exists." };
  const existing = await db.propertyQuestion.findMany({ where: { propertyId }, select: { text: true } });
  if (existing.length >= QUESTIONS_PER_PROPERTY_MAX) {
    return { error: `A property can have up to ${QUESTIONS_PER_PROPERTY_MAX} questions. Remove one first.` };
  }
  if (existing.some((q) => q.text.toLowerCase() === text.toLowerCase())) {
    return { error: "That question is already there." };
  }

  await db.propertyQuestion.create({ data: { organizationId: session.user.organizationId, propertyId, text } });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

export async function removePropertyQuestion(propertyId: string, questionId: string) {
  const { db } = await requireStaff();

  // Scoped to the property so a crafted POST can't remove another property's
  // question through this one's page. Answers already given keep their wording.
  await db.propertyQuestion.deleteMany({ where: { id: questionId, propertyId } });

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/cleaner", "layout");
}

// ---------------------------------------------------------------------------
// Health and safety checks (see PropertySafetyCheck in schema.prisma)
// ---------------------------------------------------------------------------

// A check is named by "template:<key>" until someone first touches it for
// this property (its row doesn't exist yet) and by "id:<id>" after. Resolves
// either to a row, creating it from the standard list on first use, and always
// through the property so a crafted id can't reach another property's check.
async function resolveSafetyCheck(
  db: ScopedPrismaClient,
  organizationId: string,
  property: { id: string; management: PropertyManagement },
  ref: string,
): Promise<{ id: string; title: string; intervalMonths: number; lastCompletedOn: Date | null } | null> {
  const propertyId = property.id;
  const select = { id: true, title: true, intervalMonths: true, lastCompletedOn: true } as const;
  if (ref.startsWith("id:")) {
    return db.propertySafetyCheck.findFirst({ where: { id: ref.slice(3), propertyId }, select });
  }
  const template = ref.startsWith("template:") ? templateByKey(ref.slice(9)) : null;
  // Only the checks this kind of property gets can be started from a ref.
  if (!template || !templatesFor(property.management).includes(template)) return null;
  const existing = await db.propertySafetyCheck.findFirst({ where: { propertyId, templateKey: template.key }, select });
  if (existing) return existing;
  return db.propertySafetyCheck.create({
    data: {
      organizationId,
      propertyId,
      templateKey: template.key,
      title: template.title,
      intervalMonths: defaultIntervalFor(template, property.management),
    },
    select,
  });
}

function intervalMonths(formData: FormData): number | null | "invalid" {
  const raw = str(formData, "intervalMonths");
  if (raw === null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 && n <= SAFETY_INTERVAL_MAX_MONTHS ? n : "invalid";
}

// Records the date a check was last done and/or how often it repeats, and
// works out when it is next due. Saving a new date also clears the "told staff"
// markers, so the next cycle reminds again.
export async function saveSafetyCheck(propertyId: string, ref: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const completedRaw = str(formData, "completedOn");
  const completedOn = completedRaw ? parseDateOnly(completedRaw) : null;
  if (completedRaw && !completedOn) return { error: "That is not a valid date" };
  if (completedOn && completedOn.getTime() > todayDateOnly().getTime()) {
    return { error: "Enter the date it was completed, which cannot be in the future" };
  }
  const months = intervalMonths(formData);
  if (months === "invalid") {
    return { error: `How often must be a whole number of months, between 1 and ${SAFETY_INTERVAL_MAX_MONTHS}` };
  }
  const note = str(formData, "note");
  if (note && note.length > SAFETY_NOTE_MAX) return { error: `Keep the note under ${SAFETY_NOTE_MAX} characters` };
  const files = pickedFiles(formData, "documents");
  const fileError = checkDocumentFiles(files);
  if (fileError) return { error: fileError };

  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, nickname: true, name: true, address: true, management: true },
  });
  if (!property) return { error: "Property not found" };
  const check = await resolveSafetyCheck(db, session.user.organizationId, property, ref);
  if (!check) return { error: "That check could not be found" };

  const interval = months ?? check.intervalMonths;
  const intervalChanged = months !== null && months !== check.intervalMonths;
  const last = completedOn ?? check.lastCompletedOn;
  await db.propertySafetyCheck.update({
    where: { id: check.id },
    data: {
      intervalMonths: interval,
      lastCompletedOn: last,
      dueOn: last ? dueDateFor(last, interval) : null,
      // Doing it means it applies; a note is replaced only when one is sent.
      notApplicable: false,
      ...(formData.has("note") ? { note } : {}),
      // A new date, or a different interval (which moves the due date), starts
      // the reminders and the team's task afresh.
      ...(completedOn || intervalChanged
        ? { dueSoonNotifiedAt: null, overdueNotifiedAt: null, reminderStage: 0, taskCreatedAt: null }
        : {}),
    },
  });
  if (completedOn || intervalChanged) {
    await closeSafetyTasks(
      db,
      check.id,
      { id: session.user.id, name: session.user.name ?? "Someone" },
      completedOn ? "the new date has been recorded" : "how often it repeats was changed",
    );
  }
  const saved = await saveSafetyDocuments(
    db,
    {
      organizationId: session.user.organizationId,
      checkId: check.id,
      propertyId,
      uploadedById: session.user.id,
      completedOn: completedOn ?? check.lastCompletedOn,
    },
    files,
  );
  if (saved > 0) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Property",
      entityId: propertyId,
      summary: `Added ${saved === 1 ? "a document" : `${saved} documents`} to ${check.title} at ${propertyDisplayName(property)}`,
    });
  }

  if (completedOn) {
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "Property",
      entityId: propertyId,
      summary: `Recorded ${check.title} as completed on ${formatDateOnly(completedOn)} at ${propertyDisplayName(property)}`,
    });
  }

  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/properties");
}

// "Not needed here": no gas supply, say. Reversible, and the recorded date
// stays so switching it back on doesn't lose the history.
export async function setSafetyCheckApplicable(
  propertyId: string,
  ref: string,
  applicable: boolean,
): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const property = await db.property.findUnique({ where: { id: propertyId }, select: { id: true, management: true } });
  if (!property) return { error: "Property not found" };
  const check = await resolveSafetyCheck(db, session.user.organizationId, property, ref);
  if (!check) return { error: "That check could not be found" };
  await db.propertySafetyCheck.update({ where: { id: check.id }, data: { notApplicable: !applicable } });
  if (!applicable) {
    await closeSafetyTasks(db, check.id, { id: session.user.id, name: session.user.name ?? "Someone" }, "it is not needed here");
  }

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function addCustomSafetyCheck(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const title = str(formData, "title");
  if (!title) return { error: "Say what the check is" };
  if (title.length > SAFETY_TITLE_MAX) return { error: `Keep the name under ${SAFETY_TITLE_MAX} characters` };
  const months = intervalMonths(formData);
  if (months === null || months === "invalid") {
    return { error: `How often must be a whole number of months, between 1 and ${SAFETY_INTERVAL_MAX_MONTHS}` };
  }
  const completedRaw = str(formData, "completedOn");
  const completedOn = completedRaw ? parseDateOnly(completedRaw) : null;
  if (completedRaw && !completedOn) return { error: "That is not a valid date" };
  if (completedOn && completedOn.getTime() > todayDateOnly().getTime()) {
    return { error: "Enter the date it was completed, which cannot be in the future" };
  }

  const property = await db.property.findUnique({ where: { id: propertyId }, select: { id: true } });
  if (!property) return { error: "Property not found" };

  await db.propertySafetyCheck.create({
    data: {
      organizationId: session.user.organizationId,
      propertyId,
      title,
      intervalMonths: months,
      lastCompletedOn: completedOn,
      dueOn: completedOn ? dueDateFor(completedOn, months) : null,
    },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

// Only a check the manager added can be deleted. A standard one is switched
// off with "Not needed here" instead, so it doesn't just come back.
export async function removeCustomSafetyCheck(propertyId: string, checkId: string): Promise<ActionResult> {
  const { db } = await requireStaff();

  // Its documents go with it (the rows cascade), so the files are removed too.
  const documents = await db.safetyDocument.findMany({
    where: { checkId, check: { propertyId, templateKey: null } },
    select: { path: true },
  });
  const removed = await db.propertySafetyCheck.deleteMany({ where: { id: checkId, propertyId, templateKey: null } });
  if (removed.count > 0) await deleteSafetyDocumentFiles(documents.map((d) => d.path));

  revalidatePath(`/admin/properties/${propertyId}`);
}

// Keeps certificates and reports against a check, for reference years later.
// Staff only; the files are served back through /api/safety-documents/[id].
export async function uploadSafetyDocuments(propertyId: string, ref: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const files = pickedFiles(formData, "documents");
  if (files.length === 0) return { error: "Choose a file first" };
  const fileError = checkDocumentFiles(files);
  if (fileError) return { error: fileError };

  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { id: true, nickname: true, name: true, address: true, management: true },
  });
  if (!property) return { error: "Property not found" };
  const check = await resolveSafetyCheck(db, session.user.organizationId, property, ref);
  if (!check) return { error: "That check could not be found" };

  const saved = await saveSafetyDocuments(
    db,
    {
      organizationId: session.user.organizationId,
      checkId: check.id,
      propertyId,
      uploadedById: session.user.id,
      completedOn: check.lastCompletedOn,
    },
    files,
  );
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: propertyId,
    summary: `Added ${saved === 1 ? "a document" : `${saved} documents`} to ${check.title} at ${propertyDisplayName(property)}`,
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

export async function removeSafetyDocument(propertyId: string, documentId: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  // Through the property, so a crafted id can't reach another property's file.
  const doc = await db.safetyDocument.findFirst({
    where: { id: documentId, check: { propertyId } },
    select: { id: true, path: true, fileName: true, check: { select: { title: true, property: { select: { nickname: true, name: true, address: true } } } } },
  });
  if (!doc) return;

  await db.safetyDocument.delete({ where: { id: doc.id } });
  await deleteSafetyDocumentFiles([doc.path]);
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Property",
    entityId: propertyId,
    summary: `Removed ${doc.fileName} from ${doc.check.title} at ${propertyDisplayName(doc.check.property)}`,
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}

// Staff's tick boxes. Stored as differences from the listing (see
// correctionsFrom), so the listing still updates the ones they agreed with.
export async function saveAmenities(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { db } = await requireStaff();
  const property = await db.property.findUnique({ where: { id: propertyId }, select: { amenities: true } });
  if (!property) return { error: "That property no longer exists." };

  const ticked = new Set(formData.getAll("amenity").map(String));
  await db.property.update({
    where: { id: propertyId },
    data: { ...correctionsFrom(property.amenities, ticked), amenitiesCheckedAt: new Date() },
  });
  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/properties");
}

export async function refreshAmenities(propertyId: string) {
  const { db } = await requireStaff();
  const read = await syncAmenities(db, propertyId);
  revalidatePath(`/admin/properties/${propertyId}`);
  revalidatePath("/admin/properties");
  // Said out loud: a button that quietly does nothing reads as broken.
  redirect(`/admin/properties/${propertyId}?amenities=${read ? "read" : "failed"}`);
}

// Saves the whole inventory form: how many there should be and how many were
// counted, for every item on it. With "fill" pressed, anything left uncounted
// is taken to be all there.
export async function saveInventory(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  const organizationId = session.user.organizationId;

  const property = await db.property.findUnique({ where: { id: propertyId }, include: { inventoryItems: true } });
  if (!property) return { error: "That property no longer exists." };

  const fill = formData.get("fill") === "1";
  const now = new Date();
  const rows: Prisma.PropertyInventoryItemCreateManyInput[] = [];

  for (const item of buildInventory(property, property.inventoryItems)) {
    let need = item.need;
    let have = item.have;
    const needRaw = formData.get(`need.${item.ref}`);
    const haveRaw = formData.get(`have.${item.ref}`);
    // An item that was not on the form is left as it was.
    if (typeof needRaw === "string" && typeof haveRaw === "string") {
      const parse = (raw: string) => (/^\d{1,3}$/.test(raw.trim()) ? Number(raw.trim()) : undefined);
      const wanted = needRaw.trim() === "" ? (item.standard ?? item.need) : parse(needRaw);
      const counted = haveRaw.trim() === "" ? null : parse(haveRaw);
      if (wanted === undefined || counted === undefined) {
        return { error: `Use whole numbers up to ${INVENTORY_QUANTITY_MAX} for ${item.name.toLowerCase()}.` };
      }
      need = wanted;
      have = counted;
    }
    // The ✕ on a row, and "Put back" on one that was removed.
    if (formData.get("remove") === item.ref) need = 0;
    if (formData.get("restore") === item.ref) need = item.standard ?? 1;
    if (fill && have === null && need > 0) have = need;

    // Somebody's own item set to none is taken off the list.
    if (item.standard === null && need === 0) continue;
    const expected = item.standard !== null && need === item.standard ? null : need;
    // A standard item nobody has counted or changed needs no row.
    if (item.standard !== null && expected === null && have === null) continue;

    rows.push({
      ...(item.rowId ? { id: item.rowId } : {}),
      organizationId,
      propertyId,
      key: item.key,
      room: item.room,
      name: item.name,
      expected,
      quantity: have,
      countedAt: have === null ? null : have === item.have ? (item.countedAt ?? now) : now,
      ...(item.createdAt ? { createdAt: item.createdAt } : {}),
    });
  }

  // Replaced as one, on the raw client: see checkInClean in the cleaner actions
  // for why the organisation is set by hand.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, TRUE)`;
    await tx.propertyInventoryItem.deleteMany({ where: { organizationId, propertyId } });
    if (rows.length > 0) await tx.propertyInventoryItem.createMany({ data: rows });
  });

  revalidatePath(`/admin/properties/${propertyId}`);
  // Save goes back to the overview. ✕, "Put back" and "all there" stay put.
  if (formData.get("done") === "1") redirect(`/admin/properties/${propertyId}?tab=inventory&saved=1`);
}

// Something this property keeps that the standard list does not have.
export async function addInventoryItem(propertyId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const name = str(formData, "name");
  if (!name) return { error: "Say what the item is." };
  if (name.length > INVENTORY_NAME_MAX) return { error: `Keep the name under ${INVENTORY_NAME_MAX} characters.` };
  const room = str(formData, "room");
  if (!(INVENTORY_ROOMS as readonly string[]).includes(room ?? "")) return { error: "Pick a section." };
  const need = Number(str(formData, "need") ?? 1);
  if (!Number.isInteger(need) || need < 1 || need > INVENTORY_QUANTITY_MAX) {
    return { error: `How many should there be? Use a whole number up to ${INVENTORY_QUANTITY_MAX}.` };
  }

  const property = await db.property.findUnique({ where: { id: propertyId }, include: { inventoryItems: true } });
  if (!property) return { error: "That property no longer exists." };
  const list = buildInventory(property, property.inventoryItems);
  if (list.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
    return { error: "That is already on the list." };
  }
  if (list.filter((i) => i.standard === null).length >= INVENTORY_CUSTOM_MAX) {
    return { error: `A property can have up to ${INVENTORY_CUSTOM_MAX} items of its own.` };
  }

  await db.propertyInventoryItem.create({
    data: { organizationId: session.user.organizationId, propertyId, room: room!, name, expected: need },
  });

  revalidatePath(`/admin/properties/${propertyId}`);
}
