// A colour for each person, so who said what is clear at a glance in a thread.
// Handed out in the order people joined the team, so a team of six or fewer
// never shares one, and a person keeps theirs from task to task.

export type PersonTone = {
  // The speech bubble.
  bubble: string;
  // The initials circle beside it.
  avatar: string;
};

const TONES: PersonTone[] = [
  { bubble: "bg-teal-50 ring-teal-200/70", avatar: "bg-teal-200 text-teal-900" },
  { bubble: "bg-sky-50 ring-sky-200/70", avatar: "bg-sky-200 text-sky-900" },
  { bubble: "bg-violet-50 ring-violet-200/70", avatar: "bg-violet-200 text-violet-900" },
  { bubble: "bg-amber-50 ring-amber-200/70", avatar: "bg-amber-200 text-amber-900" },
  { bubble: "bg-rose-50 ring-rose-200/70", avatar: "bg-rose-200 text-rose-900" },
  { bubble: "bg-lime-50 ring-lime-200/70", avatar: "bg-lime-200 text-lime-900" },
];

// For someone no longer on the team.
const NEUTRAL: PersonTone = { bubble: "bg-black/[0.035] ring-black/5", avatar: "bg-zinc-200 text-zinc-700" };

// `teamIds` is everyone who can comment. Ids are created in time order, so
// sorting them gives the order people joined.
export function toneLookup(teamIds: string[]): (id: string | null) => PersonTone {
  const order = [...teamIds].sort();
  return (id) => {
    const at = id === null ? -1 : order.indexOf(id);
    return at === -1 ? NEUTRAL : TONES[at % TONES.length];
  };
}
