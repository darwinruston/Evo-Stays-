// Reading a guest's name out of what a booking system or calendar sends, and
// deciding whether two bookings carry the same one. Pure, so it can be tested
// without a database.

// A "name" containing any of these is a calendar block, not a person.
const BLOCK_WORDS = new Set([
  "reserved",
  "reservation",
  "blocked",
  "block",
  "closed",
  "unavailable",
  "available",
  "airbnb",
  "vrbo",
  "maintenance",
]);

// Words that say nothing about who it is, when there is nothing else.
const FILLER_WORDS = new Set(["guest", "guests", "owner", "stay", "unknown", "test", "booking", "com", "new", "na", "n", "a"]);

// What two bookings are compared by: the same name however it is capitalised,
// spaced or accented. Null where there is no real name to compare.
export function guestKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const words = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const key = words.join(" ");
  if (key.replace(/[^\p{L}]/gu, "").length < 2) return null;
  if (words.some((w) => BLOCK_WORDS.has(w))) return null;
  if (words.every((w) => FILLER_WORDS.has(w))) return null;
  return key;
}

// A name as sent, tidied, or null where it is not one.
export function guestNameFrom(...parts: (string | null | undefined)[]): string | null {
  const name = parts
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .slice(0, 120);
  return guestKey(name) ? name : null;
}

// A calendar link only gives an event title, which is usually "Reserved" or the
// like. Taken as a name only when it plainly reads as one: two words or more,
// no numbers or brackets.
export function guestNameFromCalendar(summary: unknown): string | null {
  const text =
    typeof summary === "string"
      ? summary
      : summary && typeof summary === "object" && "val" in summary && typeof summary.val === "string"
        ? summary.val
        : "";
  const name = text.replace(/^\s*reserved\s*[-:]\s*/i, "").trim();
  if (/[\d()[\]/@]/.test(name) || name.split(/\s+/).length < 2) return null;
  return guestNameFrom(name);
}
