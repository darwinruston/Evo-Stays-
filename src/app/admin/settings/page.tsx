import { requireAdmin } from "@/lib/authz";
import { getOrgModules } from "@/lib/modules";
import { prisma } from "@/lib/prisma";
import { BUSINESS_TYPE_LABELS, MODULE_LABELS, type Modules } from "@/lib/onboarding";
import { SubmitButton } from "@/components/SubmitButton";
import { card } from "@/lib/ui";
import { InfoTooltip } from "@/components/InfoTooltip";
import { RegionFields } from "@/components/RegionFields";
import { formatMoney, regionFor } from "@/lib/region";
import { formatDateOnly, formatDateTime } from "@/lib/dateOnly";
import { XeroSettings } from "./XeroSettings";
import { KeynestSettings } from "./KeynestSettings";
import { headers } from "next/headers";
import { updateLeaveChecklist, updateModules, updateRegion } from "./actions";
import { LEAVE_ITEMS_MAX, LEAVE_ITEM_MAX_LENGTH } from "@/lib/leaveChecklist";
import { inputCompact } from "@/lib/ui";

export const metadata = { title: "Settings" };

const ORDER: (keyof Modules)[] = ["sync", "invoicing", "laundry", "stock"];

// The address KeyNest sends key dropped off notices to, on the address this site is reached at.
async function keynestWebhookUrl(token: string): Promise<string> {
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  if (base) return `${base}/api/keynest/webhook/${token}`;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost"}/api/keynest/webhook/${token}`;
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ xero?: string }> }) {
  const { xero } = await searchParams;
  const { session } = await requireAdmin();
  const [modules, organization] = await Promise.all([
    getOrgModules(session.user.organizationId),
    prisma.organization.findUnique({
      where: { id: session.user.organizationId },
      select: { name: true, businessType: true, country: true, currency: true, leaveChecklist: true, keynestApiKey: true, keynestWebhookToken: true },
    }),
  ]);

  const region = regionFor(organization?.country, organization?.currency);
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {organization?.name}
          {organization?.businessType ? ` · ${BUSINESS_TYPE_LABELS[organization.businessType]}` : ""}
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2 lg:grid-rows-[auto_1fr] [&>*]:min-w-0">
        <form action={updateRegion} className="flex flex-col gap-4 lg:col-start-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-zinc-500">Where you work</h2>
            <InfoTooltip text="Sets how money, dates and the clock are written, what an address code is called, and which health and safety starting list you get. Changing the currency does not convert amounts already recorded. Times follow the time zone of the server Evo Stays runs on. Only the United Kingdom has a full health and safety list so far: other countries get a general starting list, so always check your local rules." />
          </div>

          <div className={card("flex flex-col gap-4 p-4")}>
            <RegionFields country={region.code} currency={region.currency} />
            <p className="text-sm text-zinc-500">
              Shown like this: {formatMoney(1234.5, region)} · {formatDateOnly(now)} · {formatDateTime(now)}
            </p>
          </div>

          <div>
            <SubmitButton pendingLabel="Saving…">Save country</SubmitButton>
          </div>
        </form>

        <form action={updateModules} className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div>
            <h2 className="text-sm font-medium text-zinc-500">What you use Evo Stays for</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Switch off anything you don&apos;t need and it disappears from the menus, for you and
              your cleaners. Nothing already recorded is deleted, so turning it back on brings it all
              back.
            </p>
          </div>

          <ul className={card("divide-y divide-black/5 px-4")}>
            {ORDER.map((key) => (
              <li key={key}>
                <label className="flex cursor-pointer items-start justify-between gap-4 py-4">
                  <span>
                    <span className="block text-sm font-medium">{MODULE_LABELS[key].name}</span>
                    <span className="block text-sm text-zinc-500">{MODULE_LABELS[key].on}</span>
                  </span>
                  <input
                    type="checkbox"
                    name={key}
                    aria-label={MODULE_LABELS[key].name}
                    defaultChecked={modules[key]}
                    className="mt-1 h-5 w-5 shrink-0 accent-teal-700"
                  />
                </label>
              </li>
            ))}
          </ul>

          <div>
            <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
          </div>
        </form>

        <form action={updateLeaveChecklist} className="flex flex-col gap-4 lg:col-start-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-zinc-500">Before they leave</h2>
            <InfoTooltip text={`Cleaners see these as one short list on the last step of a clean, and press I've got it to carry on to checking out. You see on the clean that they did. These are shown at every property, one to a line, up to ${LEAVE_ITEMS_MAX}. On top of them, each property's list also covers the supplies guests use, worked out from what it has: loo roll for each bathroom, bin bags, washing-up liquid, and dishwasher tablets, laundry detergent, coffee pods, logs or BBQ fuel where it has those. Anything the property already counts as stock is not listed twice. Nothing to set up. For a question about one property only, add it on that property.`} />
          </div>
          <div className={card("flex flex-col gap-2 p-4")}>
            <label htmlFor="items" className="sr-only">
              Things to check at every property before leaving, one to a line
            </label>
            <textarea
              id="items"
              name="items"
              rows={6}
              maxLength={LEAVE_ITEMS_MAX * (LEAVE_ITEM_MAX_LENGTH + 2)}
              defaultValue={(organization?.leaveChecklist ?? []).join("\n")}
              placeholder="One to a line, for example: Left a clean tea towel out"
              className={inputCompact}
            />
          </div>
          <div>
            <SubmitButton pendingLabel="Saving…">Save list</SubmitButton>
          </div>
        </form>

        <KeynestSettings
          connected={!!organization?.keynestApiKey}
          webhookUrl={organization?.keynestWebhookToken ? await keynestWebhookUrl(organization.keynestWebhookToken) : null}
        />

        {modules.invoicing && <XeroSettings organizationId={session.user.organizationId} notice={xero} />}
      </div>
    </div>
  );
}
