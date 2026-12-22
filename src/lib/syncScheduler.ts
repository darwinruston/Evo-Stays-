import { prisma, scopedDb } from "@/lib/prisma";
import { runAllSyncs } from "@/lib/runAllSyncs";
import { checkAtRiskTurnovers } from "@/lib/turnover";
import { sendArrivalReminders, sendCheckInReminders } from "@/lib/arrival";
import { checkSafetyReminders } from "@/lib/safetyReminders";
import { checkTaskReminders } from "@/lib/taskReminders";
import { runForOrganization } from "@/lib/regionServer";
import { topUpCleanSeries } from "@/lib/cleanSeries";
import { checkStayOnQuestions } from "@/lib/stayOn";
import { syncKeynestCodes } from "@/lib/keynestSync";

const DEFAULT_INTERVAL_MINUTES = 30;
// Far shorter than the sync interval: this one is a cheap local query, and
// an "at risk" alert that lands half an hour late has lost most of its
// point. See checkAtRiskTurnovers in src/lib/turnover.ts.
const TURNOVER_CHECK_INTERVAL_MS = 10 * 60_000;
// First pass shortly after boot rather than waiting a full interval for
// cleans to start appearing on a freshly (re)started server.
const INITIAL_DELAY_MS = 60_000;
// Every minute: "check in" is sent five minutes before a time, so the ten
// minute pass would be too coarse for it.
const CHECK_IN_INTERVAL_MS = 60_000;

function intervalMs(): number {
  const raw = process.env.SYNC_INTERVAL_MINUTES;
  const minutes = raw ? Number.parseFloat(raw) : NaN;
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_INTERVAL_MINUTES) * 60_000;
}

// Self-hosted via Docker, not Vercel -- there's no platform cron to lean on,
// so this in-process interval is what actually makes syncing automatic for
// a single long-running `node server.js`. Errors are logged, never thrown --
// an unhandled rejection here must not crash the timer (or the process).
export function startSyncScheduler(): void {
  const run = () => {
    runAllSyncs().catch((err) => {
      console.error("[sync scheduler] run failed:", err);
    });
  };

  setTimeout(run, INITIAL_DELAY_MS);
  setInterval(run, intervalMs());

  // Same outer per-Organization loop as runAllSyncs -- at-risk checking is
  // also a background job with no request context of its own to scope from.
  const checkTurnovers = () => {
    prisma.organization
      .findMany({ select: { id: true } })
      .then(async (organizations) => {
        for (const org of organizations) {
          await runForOrganization(org.id, async () => {
            await topUpCleanSeries(scopedDb(org.id)).catch((err) => {
              console.error(`[repeating cleans] run failed for organisation ${org.id}:`, err);
            });
            await checkAtRiskTurnovers(scopedDb(org.id)).catch((err) => {
              console.error(`[turnover check] run failed for organisation ${org.id}:`, err);
            });
            await sendArrivalReminders(scopedDb(org.id)).catch((err) => {
              console.error(`[arrival check] run failed for organisation ${org.id}:`, err);
            });
            await checkStayOnQuestions(scopedDb(org.id)).catch((err) => {
              console.error(`[stay-on check] run failed for organisation ${org.id}:`, err);
            });
            await syncKeynestCodes(scopedDb(org.id), org.id).catch((err) => {
              console.error(`[keynest] run failed for organisation ${org.id}:`, err);
            });
            await checkSafetyReminders(scopedDb(org.id)).catch((err) => {
              console.error(`[safety check] run failed for organisation ${org.id}:`, err);
            });
            await checkTaskReminders(scopedDb(org.id)).catch((err) => {
              console.error(`[task check] run failed for organisation ${org.id}:`, err);
            });
          }).catch((err) => {
            console.error(`[background checks] could not start for organisation ${org.id}:`, err);
          });
        }
      })
      .catch((err) => {
        console.error("[turnover check] couldn't list organisations:", err);
      });
  };
  setTimeout(checkTurnovers, INITIAL_DELAY_MS);
  setInterval(checkTurnovers, TURNOVER_CHECK_INTERVAL_MS);

  const remindToCheckIn = () => {
    prisma.organization
      .findMany({ select: { id: true } })
      .then(async (organizations) => {
        for (const org of organizations) {
          await runForOrganization(org.id, () => sendCheckInReminders(scopedDb(org.id))).catch((err) => {
            console.error(`[check-in reminder] run failed for organisation ${org.id}:`, err);
          });
        }
      })
      .catch((err) => {
        console.error("[check-in reminder] couldn't list organisations:", err);
      });
  };
  setInterval(remindToCheckIn, CHECK_IN_INTERVAL_MS);
}
