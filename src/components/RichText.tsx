import { findLinks, findMentions, type Mentionable } from "@/lib/richText";

// Text somebody typed, with its web addresses made into links and any mention of
// a colleague picked out. Everything else stays plain text.
export function RichText({ text, people = [] }: { text: string; people?: Mentionable[] }) {
  const marks = [
    ...findLinks(text).map((l) => ({ ...l, kind: "link" as const })),
    ...findMentions(text, people).map((m) => ({ start: m.start, end: m.end, kind: "mention" as const, href: "" })),
  ].sort((a, b) => a.start - b.start);

  const parts: React.ReactNode[] = [];
  let done = 0;
  for (const mark of marks) {
    const words = text.slice(mark.start, mark.end);
    parts.push(text.slice(done, mark.start));
    parts.push(
      mark.kind === "link" ? (
        <a
          key={mark.start}
          href={mark.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-teal-800 underline underline-offset-2 hover:text-teal-950"
        >
          {words}
        </a>
      ) : (
        <span key={mark.start} className="rounded bg-teal-100 px-1 font-medium text-teal-900">
          {words}
        </span>
      ),
    );
    done = mark.end;
  }
  parts.push(text.slice(done));

  return <>{parts}</>;
}
