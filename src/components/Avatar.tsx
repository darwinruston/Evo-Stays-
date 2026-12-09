// Plain <img>, not next/image -- same reason as the Evo branding: the
// on-the-fly optimiser 400s on these files even though they're valid images.
// Used for people and client orgs (a circular profile photo), as opposed to
// properties (a place), which get a landscape cover photo instead.
export function Avatar({
  name,
  photoPath,
  size = 40,
  tone,
}: {
  name: string;
  photoPath?: string | null;
  size?: number;
  // Colour classes for the initials circle, where the person has a colour of their own.
  tone?: string;
}) {
  if (photoPath) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/profile-photos/${photoPath}`}
        alt={name}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full object-cover"
      />
    );
  }

  const initials =
    name
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?";

  return (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full font-medium ${tone ?? "bg-teal-100 text-teal-800"}`}
    >
      {initials}
    </div>
  );
}
