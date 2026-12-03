// Reading what people type: "@Sara Jones" to get a colleague's attention, and web
// addresses that should open when tapped. Used both in the browser, while
// typing, and on the server, to decide who is told.

export type Mentionable = { id: string; name: string };

export type Mention = { start: number; end: number; ids: string[] };

// What may come just before an @ or just after a name. This keeps email
// addresses ("jo@example.com") from counting as a mention.
const BEFORE = /[\s([{"'‘“,;:]/;
const NAME_CHARACTER = /[\p{L}\p{N}_]/u;

function startsWithName(rest: string, name: string): boolean {
  if (rest.slice(0, name.length).toLowerCase() !== name.toLowerCase()) return false;
  const next = rest.charAt(name.length);
  return next === "" || !NAME_CHARACTER.test(next);
}

// Every mention in the text. A full name is matched first (the longest that
// fits); a first name on its own counts only when one person has it, so nobody
// is called over by mistake.
export function findMentions(text: string, people: Mentionable[]): Mention[] {
  const found: Mention[] = [];
  const links = findLinks(text);
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    if (at > 0 && !BEFORE.test(text[at - 1])) continue;
    if (links.some((l) => at >= l.start && at < l.end)) continue;
    const rest = text.slice(at + 1);

    const full = people.filter((p) => startsWithName(rest, p.name));
    if (full.length > 0) {
      const length = Math.max(...full.map((p) => p.name.length));
      found.push({ start: at, end: at + 1 + length, ids: full.filter((p) => p.name.length === length).map((p) => p.id) });
      continue;
    }

    const first = people.filter((p) => startsWithName(rest, p.name.split(/\s+/)[0]));
    if (first.length === 1) {
      found.push({ start: at, end: at + 1 + first[0].name.split(/\s+/)[0].length, ids: [first[0].id] });
    }
  }
  return found;
}

export type Link = { start: number; end: number; href: string };

// Web addresses: those beginning http://, https:// or www. Nothing else is ever
// turned into a link.
export function findLinks(text: string): Link[] {
  const found: Link[] = [];
  for (const match of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    let url = match[0];
    // A full stop or comma after an address belongs to the sentence. So does a
    // closing bracket, unless the address opened one itself.
    for (;;) {
      const last = url.charAt(url.length - 1);
      const opener = last === ")" ? "(" : last === "]" ? "[" : null;
      if (/[.,;:!?'’”}]/.test(last) || (opener && url.split(opener).length < url.split(last).length)) {
        url = url.slice(0, -1);
      } else break;
    }
    if (/^(?:https?:\/\/|www\.)$/i.test(url)) continue;
    found.push({
      start: match.index,
      end: match.index + url.length,
      href: /^www\./i.test(url) ? `https://${url}` : url,
    });
  }
  return found;
}
