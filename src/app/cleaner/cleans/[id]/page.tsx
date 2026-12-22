import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { ActionForm } from "@/components/ActionForm";
import { stockSuits } from "@/lib/stockNeeds";
import { knownNoDishwasher } from "@/lib/amenities";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCleaner } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { CLEAN_STATUS_LABELS, CLEAN_STATUS_TONES } from "@/lib/cleans";
import { formatScheduledFor, formatScheduledForWithDay } from "@/lib/schedule";
import { PropertyDetails } from "@/components/PropertyDetails";
import { CleanLogView } from "@/components/CleanLogView";
import { StepProgress } from "@/components/StepProgress";
import { CleanPrepSummary, SofaBedNotice } from "@/components/CleanPrepSummary";
import { cleanPrep } from "@/lib/cleanPrep";
import { StockLevelStep } from "@/components/StockLevelStep";
import { CleaningChecklist } from "@/components/CleaningChecklist";
import { DetailsCard } from "@/components/DetailsCard";
import { bandFromDb } from "@/lib/stock";
import { sortByStockZone, stockZoneFor } from "@/lib/stockZones";
import { badge, button, card, inputCompact } from "@/lib/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { PhotoPicker } from "@/components/PhotoPicker";
import { IssueForm } from "@/components/IssueForm";
import { IssueList, toIssueRow } from "@/components/IssueList";
import { sortIssuesByUrgency } from "@/lib/issues";
import { turnoverFor } from "@/lib/turnover";
import { TurnoverNotice } from "@/components/TurnoverNotice";
import {
  checkInClean,
  updateTeamSize,
  confirmArrival,
  uploadCleanPhotos,
  recordStockLevel,
  completeClean,
  reportIssue,
  recordWelcomeLevel,
  setMyWelcomeLevel,
  addMyWelcomeItem,
  removeMyWelcomeItem,
} from "../../actions";
import { defaultArrivalTime, formatTimeOfDay } from "@/lib/arrival";
import { SafeImage } from "@/components/SafeImage";
import { getOrgModules } from "@/lib/modules";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";
import { questionField } from "@/lib/propertyQuestions";
import { getLeaveChecklist, leaveItemsFor } from "@/lib/leaveChecklist";
import { LeaveGate } from "@/components/LeaveGate";
import { KeynestCodeCard, KeynestWaitingCard, type KeynestStoreInfo } from "@/components/KeynestCodeCard";
import { WelcomePackEditor } from "@/components/WelcomePackEditor";
import { TeamSizeStepper } from "@/components/TeamSizeStepper";
import { TeamSizeChange } from "@/components/TeamSizeChange";
import { HoursCheck } from "@/components/HoursCheck";
import { formatMinutes } from "@/lib/billedHours";

export const metadata = { title: "Clean" };

// The turnover runs as a forced march: one step on screen at a time, and the
// next only appears once the current one is actually recorded. The step is
// derived from what's been captured rather than stored on the Clean -- a
// column would be a second source of truth that could disagree with the
// photos (and now stock counts) themselves.

// Photos sharing a gallery name are swiped through together when opened.
function PhotoGrid({ paths, alt, gallery, caption }: { paths: string[]; alt: string; gallery: string; caption: string }) {
  return (
    <ul className="grid grid-cols-3 gap-2">
      {paths.map((path) => (
        <li key={path} className={card("overflow-hidden")}>
          <SafeImage
            src={`/api/photos/${path}`}
            alt={alt}
            gallery={gallery}
            caption={caption}
            className="h-20 w-full object-cover lg:h-32"
          />
        </li>
      ))}
    </ul>
  );
}

function PhotoUploadStep({
  action,
  heading,
  hint,
  submitLabel,
  pendingLabel,
  inCard = false,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  heading: string;
  hint: string;
  submitLabel: string;
  pendingLabel: string;
  // Already inside a card, whose own title says what this is.
  inCard?: boolean;
}) {
  return (
    <ActionForm action={action} className={inCard ? "flex flex-col gap-3" : card("flex flex-col gap-3 p-4")}>
      <div>
        {!inCard && <h2 className="text-sm font-medium">{heading}</h2>}
        <p className={inCard ? "text-sm text-zinc-600" : "mt-1 text-sm text-zinc-600"}>{hint}</p>
      </div>
      <PhotoPicker required />
      <SubmitButton pendingLabel={pendingLabel} size="lg" fullWidth>
        {submitLabel}
      </SubmitButton>
    </ActionForm>
  );
}

// Puts the supplies list in front of the rest of a form, when there is one.
function MaybeGate({ items, children }: { items: string[]; children: React.ReactNode }) {
  return items.length > 0 ? <LeaveGate items={items}>{children}</LeaveGate> : <>{children}</>;
}

// A yes or no that has to be answered, as two big buttons.
function YesNoQuestion({ name, text }: { name: string; text: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm text-zinc-700">{text}</legend>
      <div className="flex gap-2">
        {(["yes", "no"] as const).map((value) => (
          <label key={value} className="flex-1">
            <input type="radio" name={name} value={value} required className="peer sr-only" />
            <span className="flex h-11 cursor-pointer items-center justify-center rounded-lg border border-black/15 text-sm font-medium text-zinc-700 peer-checked:border-teal-700 peer-checked:bg-teal-700 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-teal-700 peer-focus-visible:ring-offset-2">
              {value === "yes" ? "Yes" : "No"}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// The cleaner's arrival time, beside the clean's status. Until it is confirmed
// the time box is there to fill in; afterwards it reads "Arriving 10:30", with
// the box behind "Change". On a phone it drops to a line of its own.
function ArrivalTime({
  action,
  confirmed,
  suggested,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  confirmed: Date | null;
  suggested: string;
}) {
  const form = (
    <ActionForm action={action} className="flex flex-wrap items-center gap-2">
      <label htmlFor="arrivalTime" className="text-sm text-zinc-700">
        {confirmed ? "New time" : "Arriving at"}
      </label>
      {/* The width is on this wrapper, not the input: the shared input style is
          full width, and a width class on it loses to that. */}
      <span className="w-32 shrink-0">
        <input id="arrivalTime" name="arrivalTime" type="time" required defaultValue={suggested} className={inputCompact} />
      </span>
      <PendingButton className={`shrink-0 ${button(confirmed ? "secondary" : "primary", "sm")}`}>
        {confirmed ? "Update" : "Confirm"}
      </PendingButton>
    </ActionForm>
  );
  if (!confirmed) return form;
  return (
    <>
      <span className={badge("success")}>Arriving {formatTimeOfDay(confirmed)}</span>
      {/* Keyed on the time so that saving a new one folds it away again. */}
      <details key={confirmed.toISOString()} className="open:w-full">
        <summary className="w-fit cursor-pointer list-none text-sm text-zinc-500 underline decoration-dotted underline-offset-2 hover:text-zinc-900 [&::-webkit-details-marker]:hidden">
          Change
        </summary>
        <div className="mt-2">{form}</div>
      </details>
    </>
  );
}

export default async function CleanerCleanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  // Set when reached from the Calendar's day agenda (see
  // src/app/cleaner/calendar/page.tsx) so "back" returns to that same
  // month/day instead of always dropping to My cleans / the current month.
  searchParams: Promise<{ from?: string; month?: string; day?: string }>;
}) {
  const { session, db } = await requireCleaner();
  const { id } = await params;
  const { from, month, day } = await searchParams;

  const backHref =
    from === "calendar"
      ? `/cleaner/calendar?${new URLSearchParams({ ...(month ? { month } : {}), ...(day ? { day } : {}) }).toString()}`
      : "/cleaner";
  const backLabel = from === "calendar" ? "← Calendar" : "← My cleans";

  // Scoped in the query: a clean assigned to someone else simply doesn't
  // resolve, so there's no branch where another cleaner's job could render.
  const clean = await db.clean.findFirst({
    where: { id, assignedToId: session.user.id, ...SHOWN_TO_CLEANERS },
    include: {
      property: {
        include: {
          stockLevels: { include: { stockItem: true } },
          images: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
          checklistItems: { orderBy: { createdAt: "asc" }, select: { room: true, text: true } },
          questions: { orderBy: { createdAt: "asc" }, select: { id: true, text: true } },
          welcomeItems: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, band: true } },
          // Anything already known to be wrong here and not yet fixed --
          // so the cleaner isn't surprised by it, and doesn't spend time
          // reporting the same broken shower a second time.
          issues: {
            where: { status: { not: "RESOLVED" } },
            include: { _count: { select: { photos: true } } },
          },
        },
      },
      issues: { orderBy: { createdAt: "asc" }, include: { _count: { select: { photos: true } } } },
      log: {
        include: {
          recordedBy: { select: { name: true } },
          photos: true,
          stockUsage: { include: { stockItem: true } },
          answers: { orderBy: { createdAt: "asc" } },
          welcomeItems: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  });
  if (!clean) notFound();

  const title = propertyDisplayName(clean.property);
  const referencePhotos = clean.property.images.map((img) => img.path);
  const photos = clean.log?.photos ?? [];
  const before = photos.filter((p) => p.stage === "BEFORE").map((p) => p.path);
  const after = photos.filter((p) => p.stage === "AFTER").map((p) => p.path);

  // Opt-in per property: a place with nothing configured skips straight past
  // this step, so rolling out stock tracking doesn't hold up every turnover
  // everywhere else.
  // Whoever came last time to this property: the starting point for "how many
  // of you are cleaning?", so a regular pair does not have to change it every
  // visit.
  const lastVisit =
    clean.status === "PENDING"
      ? await db.cleanLog.findFirst({
          where: { clean: { propertyId: clean.propertyId, assignedToId: session.user.id } },
          orderBy: [{ arrivedAt: "desc" }, { createdAt: "desc" }],
          select: { teamSize: true },
        })
      : null;
  const usualTeamSize = lastVisit?.teamSize ?? 1;

  // Some cleaners can lower the paid time at check-out, for a pair where one
  // steps out. The office switches it on person by person.
  const canAdjustHours =
    clean.status === "IN_PROGRESS"
      ? ((await db.user.findUnique({ where: { id: session.user.id }, select: { canAdjustHours: true } }))?.canAdjustHours ?? false)
      : false;
  const arrivedMs = (clean.log?.arrivedAt ?? clean.arrivedAt)?.getTime() ?? null;

  const stockModuleOn = (await getOrgModules(session.user.organizationId)).stock;
  // In walking order (the kitchen, then the kitchen cupboard, the bathroom...,
  // worked out from the item names, see src/lib/stockZones.ts) so nobody is
  // back and forth across the house. Same order every time, so "item 2 of 3"
  // means the same on every reload.
  const stockItems = stockModuleOn
    ? sortByStockZone(
        clean.property.stockLevels.filter((l) => stockSuits(l.stockItem.name, clean.property)),
        (l) => l.stockItem.name,
      )
    : [];
  const recordedStockItemIds = new Set((clean.log?.stockUsage ?? []).map((u) => u.stockItemId));
  const stockDone =
    stockItems.length === 0 || stockItems.every((s) => recordedStockItemIds.has(s.stockItemId));

  // The short list for just before they leave: the company's own, and the
  // supplies guests use at this property (not asked twice where the stock step
  // already counts them).
  const leaveChecklist =
    clean.status === "IN_PROGRESS"
      ? leaveItemsFor(
          await getLeaveChecklist(session.user.organizationId),
          clean.property,
          stockItems.map((s) => s.stockItem.name),
        )
      : [];

  // The next item still needing a level -- stock items are worked through
  // one at a time, in the same fixed order they were configured in, so
  // "item 2 of 3" means the same thing on every reload of this step. Folded
  // into one nullable value (rather than two separately-nullable ones) so
  // the JSX below only has one thing to null-check. Pre-highlighted with
  // whatever was last recorded -- the cleaner still confirms it against the
  // shelf, this is just the fast "looks right" path.
  const nextUp = stockItems.find((l) => !recordedStockItemIds.has(l.stockItemId));
  // Where they are in the current area: "Kitchen cupboard, 2 of 4", and whether
  // this is the first thing in a new one (so the screen can say it is time to
  // move on).
  const nextZone = nextUp ? stockZoneFor(nextUp.stockItem.name) : null;
  const inNextArea = nextUp
    ? stockItems.filter((l) => (stockZoneFor(l.stockItem.name)?.id ?? null) === (nextZone?.id ?? null))
    : [];
  const doneInNextArea = inNextArea.filter((l) => recordedStockItemIds.has(l.stockItemId)).length;
  const currentStockStep = nextUp
    ? {
        level: nextUp,
        band: bandFromDb(nextUp.band),
        reason: "Based on what was last recorded, check the shelf.",
        areaName: nextZone?.name ?? null,
        areaPosition: doneInNextArea + 1,
        areaTotal: inNextArea.length,
        movedOn: doneInNextArea === 0 && recordedStockItemIds.size > 0,
      }
    : null;

  // The welcome pack is its own step, only where the property has one.
  const pack = clean.property.welcomeItems;
  const packRecords = clean.log?.welcomeItems ?? [];
  const packDone = pack.every((item) => packRecords.some((r) => r.itemId === item.id));
  // One at a time, like stock.
  const nextInPack = pack.find((item) => !packRecords.some((r) => r.itemId === item.id));
  const packRecorded = pack.filter((item) => packRecords.some((r) => r.itemId === item.id)).length;

  const stage =
    clean.status === "PENDING"
      ? "Arrive"
      : after.length === 0
        ? "Photos"
        : !stockDone
          ? "Stock"
          : !packDone
            ? "Welcome"
            : "Finish";
  const steps = ["Arrive", "Photos", "Stock", ...(pack.length > 0 ? ["Welcome"] : []), "Finish"];

  const prep = cleanPrep(clean.property, clean.guestCount);

  // Known issues exclude anything reported on this very visit -- those are
  // listed separately under "Reported this visit", not as prior knowledge.
  const knownIssues = sortIssuesByUrgency(clean.property.issues.filter((i) => i.cleanId !== clean.id));
  const reportedHere = clean.issues;

  const active = clean.status === "PENDING" || clean.status === "IN_PROGRESS";
  const turnover = active ? await turnoverFor(db, clean) : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href={backHref} className="text-sm text-zinc-500 hover:text-zinc-900">
          {backLabel}
        </Link>
        <h1 className="mt-2 text-lg font-semibold tracking-tight">
          <Link href={`/cleaner/properties/${clean.property.id}`} className="hover:underline">
            {title}
          </Link>
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-zinc-500">
          {clean.scheduledFor ? formatScheduledForWithDay(clean.scheduledFor) : "Not scheduled"}
          <span className={badge(CLEAN_STATUS_TONES[clean.status])}>
            {CLEAN_STATUS_LABELS[clean.status]}
          </span>
          {clean.status === "PENDING" && clean.scheduledFor && (
            <ArrivalTime
              action={confirmArrival.bind(null, clean.id)}
              confirmed={clean.plannedArrivalAt}
              suggested={defaultArrivalTime(clean)}
            />
          )}
        </div>
        {(clean.status === "PENDING" || clean.status === "IN_PROGRESS") && (
          <CleanPrepSummary prep={prep} className="mt-1.5 text-sm" />
        )}
      </div>

      {clean.status === "IN_PROGRESS" && <StepProgress steps={steps} current={steps.indexOf(stage)} />}

      {/* Before the sofa bed banner and everything else -- a deadline is the
          one fact that changes how the whole visit should be paced. */}
      {turnover && <TurnoverNotice turnover={turnover} />}

      {clean.status === "PENDING" && !clean.keynestCode && clean.keynestWaiting && <KeynestWaitingCard />}

      {/* The key for this clean, as soon as the office system has booked it. */}
      {clean.status === "PENDING" && clean.keynestCode && (
        <KeynestCodeCard
          code={clean.keynestCode}
          link={clean.keynestCodeLink}
          validTo={clean.keynestCodeValidTo}
          store={(clean.keynestStore as KeynestStoreInfo | null) ?? null}
        />
      )}

      {/* Stays on screen for the whole visit, not just a glance at check-in
          -- the small icon above is easy to walk past, and the actual
          prep still has to happen at some point before check-out. */}
      {clean.status === "IN_PROGRESS" && prep.sofaBedNeeded && <SofaBedNotice />}

      {clean.instructions && clean.status !== "COMPLETED" && (
        <div className={card("p-4")}>
          <h2 className="mb-1 text-sm font-medium">Instructions</h2>
          <p className="text-sm whitespace-pre-line text-zinc-600">{clean.instructions}</p>
        </div>
      )}

      {/* Step 1 -- getting in. The access details are the whole point of this
          screen before check-in, so they lead. */}
      {clean.status === "PENDING" && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr] [&>*]:min-w-0">
          <div className="flex flex-col gap-6 lg:col-start-1">
            <PropertyDetails property={clean.property} showAmenities />
            {knownIssues.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-medium text-zinc-500">Known issues ({knownIssues.length})</h2>
                <IssueList issues={knownIssues.map((i) => toIssueRow(i))} showSeverity={false} />
              </section>
            )}
            {pack.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-medium text-zinc-500">Welcome pack to set out</h2>
                <ul className={card("flex list-inside list-disc flex-col gap-1 p-4 text-sm")}>
                  {pack.map((item) => (
                    <li key={item.id}>{item.name}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <div className="flex flex-col gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {referencePhotos.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="text-sm font-medium text-zinc-500">
                  What it should look like ({referencePhotos.length})
                </h2>
                <PhotoGrid paths={referencePhotos} alt={title} gallery="reference" caption="What it should look like" />
              </section>
            )}
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium text-zinc-500">Cleaning checklist</h2>
              <CleaningChecklist extras={clean.property.checklistItems} noDishwasher={knownNoDishwasher(clean.property)} />
            </section>
          </div>
          <ActionForm action={checkInClean.bind(null, clean.id)} className="flex flex-col gap-5 lg:col-start-1">
            {/* A helper or a whole team may arrive: everyone on the clean is
                paid for, so say how many before starting. Starts at whoever
                came last time to this property. */}
            <section className={card("flex flex-col items-center gap-3 p-5")}>
              <h2 className="text-sm font-medium">How many of you are cleaning?</h2>
              <TeamSizeStepper defaultValue={usualTeamSize} />
              <p className="text-center text-xs text-zinc-500">
                Count everyone who is here to clean, you included. Hourly pay is for everyone on the clean.
              </p>
            </section>
            <PendingButton className={`w-full ${button("primary", "lg")}`}>
              I&apos;ve arrived, check in
            </PendingButton>
          </ActionForm>
        </div>
      )}

      {clean.status === "IN_PROGRESS" && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 [&>*]:min-w-0">
          <div className="flex flex-col gap-6">
            {clean.arrivedAt && (
              <p className="text-sm text-zinc-600">
                Checked in at {formatScheduledFor(clean.arrivedAt)}.
              </p>
            )}
            {clean.log && (
              <TeamSizeChange size={clean.log.teamSize} action={updateTeamSize.bind(null, clean.id)} />
            )}

            {/* Step 2 -- do the work, then the after shots. Before photos are only
                for a place found in a bad state, so they sit folded away. */}
            {stage === "Photos" && (
              <>
                {before.length === 0 && (
                  <DetailsCard summary="Found it in a bad state? Add before photos">
                    <PhotoUploadStep
                      action={uploadCleanPhotos.bind(null, clean.id, "BEFORE")}
                      heading="Before photos"
                      inCard
                      hint="Only if the place was left in a bad condition or something is damaged. Photograph it as you found it, then use Report a problem below so the office hears about it. Skip this otherwise."
                      submitLabel="Save before photos"
                      pendingLabel="Saving…"
                    />
                  </DetailsCard>
                )}
                <PhotoUploadStep
                  action={uploadCleanPhotos.bind(null, clean.id, "AFTER")}
                  heading="After photos"
                  hint={
                    pack.length > 0
                      ? "Once the turnover is done and the welcome pack is set out, photograph the finished result."
                      : "Once the turnover is done, photograph the finished result."
                  }
                  submitLabel="Save after photos"
                  pendingLabel="Saving…"
                />
                {before.length > 0 && (
                  <section className="flex flex-col gap-2">
                    <h2 className="text-sm font-medium text-zinc-500">Before ({before.length})</h2>
                    <PhotoGrid paths={before} alt={title} gallery="visit" caption="Before" />
                  </section>
                )}
              </>
            )}

            {/* Step 3 -- what's on the shelf, one item at a time. Only reached
                when the property actually has items configured; otherwise the
                step is skipped entirely. */}
            {stage === "Stock" && currentStockStep && (
              <StockLevelStep
                key={currentStockStep.level.stockItemId}
                action={recordStockLevel.bind(null, clean.id, currentStockStep.level.stockItemId)}
                itemName={currentStockStep.level.stockItem.name}
                predicted={currentStockStep.band}
                reason={currentStockStep.reason}
                position={recordedStockItemIds.size + 1}
                total={stockItems.length}
                areaName={currentStockStep.areaName}
                areaPosition={currentStockStep.areaPosition}
                areaTotal={currentStockStep.areaTotal}
                movedOn={currentStockStep.movedOn}
              />
            )}

            {/* Step 4 -- the welcome pack, where the property has one, gone
                through the same way as stock. */}
            {stage === "Welcome" && nextInPack && (
              <>
                <StockLevelStep
                  key={nextInPack.id}
                  label="Welcome pack"
                  action={recordWelcomeLevel.bind(null, clean.id, nextInPack.id)}
                  itemName={nextInPack.name}
                  predicted={bandFromDb(nextInPack.band)}
                  reason="Based on what was last recorded, check what there is."
                  position={packRecorded + 1}
                  total={pack.length}
                  areaName={null}
                  areaPosition={0}
                  areaTotal={0}
                  movedOn={false}
                />
                <DetailsCard summary="Change what's in this pack">
                  <WelcomePackEditor
                    items={pack}
                    add={addMyWelcomeItem.bind(null, clean.property.id)}
                    remove={removeMyWelcomeItem.bind(null, clean.property.id)}
                    setLevel={setMyWelcomeLevel.bind(null, clean.property.id)}
                  />
                </DetailsCard>
              </>
            )}

            {/* Last step -- write it up and leave. */}
            {stage === "Finish" && (
              <>
                <ActionForm
                  action={completeClean.bind(null, clean.id)}
                  className={card("flex flex-col gap-3 p-4")}
                >
                  {/* The supplies list comes up first, and the rest of the step once
                      "I've got it" is pressed. */}
                  <MaybeGate items={leaveChecklist.map((item) => item.text)}>
                  {canAdjustHours && arrivedMs !== null && clean.log && (
                    <HoursCheck arrivedAt={arrivedMs} teamSize={clean.log.teamSize} />
                  )}
                  {clean.property.questions.length > 0 && (
                    <div className="flex flex-col gap-3 border-b border-black/5 pb-4">
                      <h2 className="text-sm font-medium">Questions for this property</h2>
                      {clean.property.questions.map((q) => (
                        <YesNoQuestion key={q.id} name={questionField(q.id)} text={q.text} />
                      ))}
                    </div>
                  )}
                  <div>
                    <h2 className="text-sm font-medium">Notes</h2>
                    <p className="mt-1 text-sm text-zinc-600">
                      Last step: only if there&apos;s something worth flagging. Leave it blank otherwise.
                    </p>
                  </div>
                  <textarea
                    name="note"
                    rows={4}
                    placeholder="Anything that needs following up -- leave blank if nothing to report."
                    className={inputCompact}
                  />
                  <SubmitButton pendingLabel="Completing…" size="lg" fullWidth>
                    Check out &amp; complete
                  </SubmitButton>
                  </MaybeGate>
                </ActionForm>

                <section className="flex flex-col gap-2">
                  {before.length > 0 && (
                    <>
                      <h2 className="text-sm font-medium text-zinc-500">Before ({before.length})</h2>
                      <PhotoGrid paths={before} alt={title} gallery="visit" caption="Before" />
                    </>
                  )}
                  <h2 className={`${before.length > 0 ? "mt-2 " : ""}text-sm font-medium text-zinc-500`}>After ({after.length})</h2>
                  <PhotoGrid paths={after} alt={title} gallery="visit" caption="After" />
                </section>
              </>
            )}
          </div>

          <div className="flex flex-col gap-6">
            {/* Kept to hand throughout -- worth checking back against mid-clean,
                not just once before starting. Property details last: access
                codes and quirks matter most on the doorstep, so once you're in
                and working, the checklist and reference photos are what you're
                actually reaching for first. */}
            {/* Available at every step, not just one -- a problem can turn up
                at any point in a turnover, and reporting it never blocks
                carrying on. */}
            <DetailsCard
              summary={reportedHere.length > 0 ? `Report a problem (${reportedHere.length} reported)` : "Report a problem"}
            >
              <div className="flex flex-col gap-4">
                {reportedHere.length > 0 && (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Reported this visit</h3>
                    <IssueList issues={reportedHere.map((i) => toIssueRow(i))} showSeverity={false} />
                  </section>
                )}
                <IssueForm
                  action={reportIssue.bind(null, clean.id)}
                  idPrefix="report"
                  submitLabel="Send report"
                  submitClassName={`w-full ${button("secondary", "lg")}`}
                  sentMessage="Sent. The office has been told. Add another if there's more."
                />
              </div>
            </DetailsCard>

            {knownIssues.length > 0 && (
              <DetailsCard summary={`Known issues (${knownIssues.length})`}>
                <IssueList issues={knownIssues.map((i) => toIssueRow(i))} showSeverity={false} />
              </DetailsCard>
            )}

            <DetailsCard summary="Cleaning checklist">
              <CleaningChecklist extras={clean.property.checklistItems} noDishwasher={knownNoDishwasher(clean.property)} />
            </DetailsCard>

            {referencePhotos.length > 0 && (
              <DetailsCard summary={`Reference photos (${referencePhotos.length})`}>
                <PhotoGrid paths={referencePhotos} alt={title} gallery="reference" caption="What it should look like" />
              </DetailsCard>
            )}

            <DetailsCard summary="Property details">
              <PropertyDetails property={clean.property} showAmenities />
            </DetailsCard>
          </div>
        </div>
      )}

      {clean.status === "COMPLETED" && clean.log && (
        <section className="flex flex-col gap-3 border-t border-black/5 pt-6">
          <h2 className="text-sm font-medium text-zinc-500">What you recorded</h2>
          <CleanLogView log={clean.log} alt={title} />
          {clean.log.billedMinutes !== null && (
            <p className="text-sm text-zinc-600">You changed the paid time to {formatMinutes(clean.log.billedMinutes)}.</p>
          )}
          {reportedHere.length > 0 && (
            <>
              <h2 className="mt-2 text-sm font-medium text-zinc-500">Problems you reported</h2>
              <IssueList issues={reportedHere.map((i) => toIssueRow(i))} showSeverity={false} />
            </>
          )}
        </section>
      )}

      {clean.status === "CANCELLED" && (
        <p className="text-sm text-zinc-600">This clean was cancelled, nothing to do.</p>
      )}
    </div>
  );
}
