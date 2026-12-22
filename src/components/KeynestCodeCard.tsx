import { card } from "@/lib/ui";
import { formatTimeOfDay } from "@/lib/arrival";

export type KeynestStoreInfo = { name?: string; address?: string; hours?: string };

// The cleaner's KeyNest collection code for a clean, and where to collect the
// key from. Shown before they check in, which is when they need it.
export function KeynestCodeCard({
  code,
  link,
  validTo,
  store,
}: {
  code: string;
  link: string | null;
  validTo: Date | null;
  store: KeynestStoreInfo | null;
}) {
  return (
    <section className={card("flex flex-col gap-2 p-4")}>
      <h2 className="text-sm font-medium">KeyNest key</h2>
      <p className="text-3xl font-semibold tracking-widest tabular-nums" aria-label={`Collection code ${code.split("").join(" ")}`}>
        {code}
      </p>
      <p className="text-sm text-zinc-600">
        Your collection code{validTo ? `, valid until ${formatTimeOfDay(validTo)}` : ""}.
      </p>
      {store?.name && (
        <p className="text-sm text-zinc-600">
          Collect from <span className="font-medium text-zinc-900">{store.name}</span>
          {store.address ? `, ${store.address}` : ""}
          {store.hours ? `. Open ${store.hours.replace(/<br\s*\/?>/gi, ", ")}` : ""}
        </p>
      )}
      {link && (
        <a href={link} target="_blank" rel="noopener noreferrer" className="w-fit text-sm text-teal-800 underline underline-offset-2">
          Open in KeyNest
        </a>
      )}
    </section>
  );
}

// Before the key is back in KeyNest there is no code to show. Said plainly, so
// the cleaner knows it is not a fault and that they will be told.
export function KeynestWaitingCard() {
  return (
    <section className={card("flex flex-col gap-1 p-4")}>
      <h2 className="text-sm font-medium">KeyNest key</h2>
      <p className="text-sm text-zinc-600">
        The key has not been put back in KeyNest yet. As soon as it is, your code appears here and you will get an alert.
      </p>
    </section>
  );
}
