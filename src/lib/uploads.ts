import { createHash, randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { EXTENSION_BY_TYPE, isAllowedImageType } from "@/lib/imageTypes";

// Local disk storage, outside `public` so files are only reachable through
// the authenticated route handler at /api/photos/[...path] -- which is also
// where per-client access is enforced, since one host must never see another
// host's property photos. Fine for local dev; swap for cloud object storage
// before deploying somewhere without a persistent filesystem, same as the
// SQLite -> Postgres swap.
export const STORAGE_ROOT = path.join(process.cwd(), "storage", "property-photos");

// Laundry tickets stopped being photographed once the laundry company
// started collecting/dropping off at the property directly (see the
// comment on LaundryLoad.receiptPath in schema.prisma) -- nothing writes
// here any more. Kept only so /api/laundry-photos/[...path]/route.ts can
// still serve tickets photographed before that change.
export const LAUNDRY_STORAGE_ROOT = path.join(process.cwd(), "storage", "laundry-photos");

// Saves uploaded property images to disk and returns their storage-relative
// paths (as stored on PropertyImage.path). The leading path segment is the
// property id, which is what the serving route checks ownership against.
// See src/lib/imageTypes.ts for the allowed formats, and why the stored
// extension comes from the checked type rather than the filename.
export async function savePropertyPhotos(propertyId: string, files: File[]): Promise<string[]> {
  const images = files.filter((f) => f.size > 0);
  for (const file of images) {
    if (!isAllowedImageType(file.type)) {
      throw new Error(`Unsupported file type: ${file.type || "unknown"}. Photos only.`);
    }
  }

  if (images.length === 0) return [];

  const dir = path.join(STORAGE_ROOT, propertyId);
  await mkdir(dir, { recursive: true });

  const paths: string[] = [];
  for (const file of images) {
    const ext = EXTENSION_BY_TYPE[file.type];
    const filename = `${randomUUID()}${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(dir, filename), buffer);
    paths.push(`${propertyId}/${filename}`);
  }
  return paths;
}

// Downloads a property's cover photo straight from its connected PMS at
// import time (see PmsAdapter.fetchCoverPhotoUrl / importPmsListings in
// src/app/admin/clients/actions.ts), rather than staff having to save it
// from the PMS and re-upload it by hand. A basic content-type check guards
// against silently saving an error page as a ".jpg" if the CDN URL ever
// 404s or redirects somewhere unexpected -- otherwise the same disk layout
// as savePropertyPhotos, just fed from a fetch() response instead of a
// browser File.
export async function savePmsCoverPhoto(propertyId: string, photoUrl: string): Promise<string> {
  const res = await fetch(photoUrl);
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !contentType.startsWith("image/")) {
    throw new Error(`Couldn't download cover photo (${res.status} ${contentType})`);
  }

  const dir = path.join(STORAGE_ROOT, propertyId);
  await mkdir(dir, { recursive: true });

  const ext = path.extname(new URL(photoUrl).pathname) || ".jpg";
  const filename = `${randomUUID()}${ext}`;
  const buffer = Buffer.from(await res.arrayBuffer());
  await writeFile(path.join(dir, filename), buffer);
  return `${propertyId}/${filename}`;
}

// The most photos one fetch brings in, and the largest one it will take.
export const PMS_PHOTOS_MAX = 60;
const PMS_PHOTO_MAX_BYTES = 25 * 1024 * 1024;
const PMS_PHOTO_PARALLEL = 4;

const fingerprint = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");

// Downloads a listing's photos from its connected PMS and keeps the ones the
// property does not already have. "Already have" is decided by the picture
// itself, not its address, so running it again adds nothing, and the cover
// photo fetched earlier (or one uploaded by hand) is not added a second time.
// Returns the new files' storage paths in the listing's own order, plus how
// many were already here and how many could not be used.
export async function savePmsPhotos(
  propertyId: string,
  urls: string[],
  existingPaths: string[],
): Promise<{ saved: string[]; alreadyHad: number; failed: number }> {
  const seen = new Set<string>();
  for (const existing of existingPaths) {
    try {
      seen.add(fingerprint(await readFile(path.join(STORAGE_ROOT, existing))));
    } catch {
      // A file that has gone missing cannot be a duplicate of anything.
    }
  }

  // Downloaded a few at a time, kept in the listing's order.
  const downloaded: ({ buffer: Buffer; ext: string } | null)[] = new Array(urls.length).fill(null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PMS_PHOTO_PARALLEL, urls.length) }, async () => {
      while (next < urls.length) {
        const i = next++;
        try {
          const res = await fetch(urls[i], { signal: AbortSignal.timeout(30_000) });
          const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
          if (!res.ok || !isAllowedImageType(type)) continue;
          const buffer = Buffer.from(await res.arrayBuffer());
          if (buffer.length === 0 || buffer.length > PMS_PHOTO_MAX_BYTES) continue;
          downloaded[i] = { buffer, ext: EXTENSION_BY_TYPE[type] };
        } catch {
          // This one could not be downloaded.
        }
      }
    }),
  );

  const dir = path.join(STORAGE_ROOT, propertyId);
  await mkdir(dir, { recursive: true });
  const saved: string[] = [];
  let alreadyHad = 0;
  let failed = 0;
  for (const photo of downloaded) {
    if (!photo) {
      failed++;
      continue;
    }
    const print = fingerprint(photo.buffer);
    if (seen.has(print)) {
      alreadyHad++;
      continue;
    }
    seen.add(print);
    const filename = `${randomUUID()}${photo.ext}`;
    await writeFile(path.join(dir, filename), photo.buffer);
    saved.push(`${propertyId}/${filename}`);
  }
  return { saved, alreadyHad, failed };
}
