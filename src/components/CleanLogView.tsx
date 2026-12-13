import type { StockLevelBand as PrismaStockLevelBand } from "@prisma/client";
import { formatDuration, formatScheduledFor } from "@/lib/schedule";
import { bandFromDb } from "@/lib/stock";
import { card } from "@/lib/ui";
import { SafeImage } from "@/components/SafeImage";
import { StockLevelIndicator } from "@/components/StockLevelIndicator";
import { welcomeLabel } from "@/lib/welcomePack";

type LogPhoto = { id: string; path: string; stage: "BEFORE" | "AFTER" };
type LogStockUsage = {
  id: string;
  band: PrismaStockLevelBand;
  stockItem: { name: string };
};

type LogAnswer = { id: string; questionText: string; yes: boolean };

type LogWelcomeItem = { id: string; name: string; quantity: number; putOut: boolean };

type LogLike = {
  note: string | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
  teamSize?: number;
  recordedBy: { name: string };
  photos: LogPhoto[];
  stockUsage?: LogStockUsage[];
  answers?: LogAnswer[];
  welcomeItems?: LogWelcomeItem[];
};

function PhotoGroup({ title, photos, alt }: { title: string; photos: LogPhoto[]; alt: string }) {
  if (photos.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{title}</h3>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((p) => (
          <li key={p.id} className={card("overflow-hidden")}>
            <SafeImage
              src={`/api/photos/${p.path}`}
              alt={alt}
              gallery="visit"
              caption={title}
              className="h-32 w-full object-cover"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function StockUsageGroup({ usage }: { usage: LogStockUsage[] }) {
  if (usage.length === 0) return null;
  return (
    // Kept narrow, with a line between rows, so each level sits by its item
    // even on a wide screen.
    <div className="flex max-w-sm flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Stock checked</h3>
      <ul className={card("divide-y divide-black/5 px-4 py-1")}>
        {usage.map((u) => (
          <li key={u.id} className="flex items-center justify-between gap-4 py-2 text-sm">
            <span className="text-zinc-600">{u.stockItem.name}</span>
            <StockLevelIndicator band={bandFromDb(u.band)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function WelcomeGroup({ items }: { items: LogWelcomeItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex max-w-sm flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Welcome pack</h3>
      <ul className={card("divide-y divide-black/5 px-4 py-1")}>
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-2 text-sm">
            <span className="min-w-0 text-zinc-600 [overflow-wrap:anywhere]">{welcomeLabel(item)}</span>
            <span className={`shrink-0 font-medium ${item.putOut ? "text-zinc-900" : "text-amber-700"}`}>
              {item.putOut ? "Put out" : "Not put out"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The property's own questions and what the cleaner answered.
function AnswersGroup({ answers }: { answers: LogAnswer[] }) {
  if (answers.length === 0) return null;
  return (
    <div className="flex max-w-sm flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Questions answered</h3>
      <ul className={card("divide-y divide-black/5 px-4 py-1")}>
        {answers.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-4 py-2 text-sm">
            <span className="min-w-0 text-zinc-600 [overflow-wrap:anywhere]">{a.questionText}</span>
            <span className="shrink-0 font-medium text-zinc-900">{a.yes ? "Yes" : "No"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What actually happened on a turnover. Shown to staff, to the cleaner who
// did it, and to the owning client -- there's nothing here a host shouldn't
// see about their own property.
export function CleanLogView({ log, alt }: { log: LogLike; alt: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm text-zinc-600">
        {log.arrivedAt && log.departedAt ? (
          <>
            {formatScheduledFor(log.arrivedAt)} – {formatScheduledFor(log.departedAt)} (
            {formatDuration(log.arrivedAt, log.departedAt)})
          </>
        ) : (
          "Time on site not recorded"
        )}
        {` · ${log.recordedBy.name}`}
        {log.teamSize !== undefined && log.teamSize > 1 && ` · Team of ${log.teamSize}`}
      </div>

      {log.note && <p className="text-sm whitespace-pre-line text-zinc-600">{log.note}</p>}

      <PhotoGroup title="Before" photos={log.photos.filter((p) => p.stage === "BEFORE")} alt={alt} />
      <PhotoGroup title="After" photos={log.photos.filter((p) => p.stage === "AFTER")} alt={alt} />
      {log.welcomeItems && <WelcomeGroup items={log.welcomeItems} />}
      {log.answers && <AnswersGroup answers={log.answers} />}
      {log.stockUsage && <StockUsageGroup usage={log.stockUsage} />}
    </div>
  );
}
