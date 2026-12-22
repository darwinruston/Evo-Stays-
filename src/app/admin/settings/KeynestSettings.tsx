import { InfoTooltip } from "@/components/InfoTooltip";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmAction } from "@/components/ConfirmAction";
import { PendingButton } from "@/components/PendingButton";
import { button, card, inputCompact } from "@/lib/ui";
import { connectKeynest, disconnectKeynest } from "./actions";

// Where a company connects its KeyNest account. The key is only ever typed in,
// never shown back. The address for KeyNest's notices is shown, as it has to be
// pasted into KeyNest.
export function KeynestSettings({ connected, webhookUrl }: { connected: boolean; webhookUrl: string | null }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium text-zinc-500">KeyNest</h2>
        <InfoTooltip text="Gives each cleaner their KeyNest collection code for a clean automatically. Once a property is linked to its key (edit the property and tick KeyNest), a code is booked in the cleaner's name for the day of the clean, from late afternoon the day before, and shown on their clean. It is replaced if the clean moves or changes cleaner, and cancelled if the clean is. You need API access switched on by KeyNest (ask their support), then make the key under your profile on secure.keynest.com. The key is kept encrypted and cannot be read back." />
      </div>

      {connected ? (
        <div className={card("flex flex-col gap-4 p-4")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              <strong>Connected.</strong> Link each property to its key when you edit it.
            </p>
            <ConfirmAction
              action={disconnectKeynest}
              label="Disconnect"
              question="Disconnect KeyNest? No more codes will be booked. Codes already given to cleaners stay on their cleans."
              confirmLabel="Yes, disconnect"
            />
          </div>
          {webhookUrl && (
            <div className="flex flex-col gap-1.5">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                Instant codes
                <InfoTooltip text="Without this, a cleaner's code is booked within ten minutes of the guest putting the key back. With it, KeyNest tells Evo Stays the moment the key is dropped off, and the code is booked straight away. Sign in at secure.keynest.com, open your profile, and paste this address into Webhook URL. It only works if this site can be reached from the internet. Keep the address private." />
              </p>
              <code className="block rounded-md bg-zinc-100 px-3 py-2 text-xs break-all select-all">{webhookUrl}</code>
            </div>
          )}
          <ActionForm action={connectKeynest} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-zinc-500">
              Use a different API key
              <input
                name="apiKey"
                type="password"
                autoComplete="off"
                spellCheck={false}
                className={inputCompact}
              />
            </label>
            <PendingButton className={button("secondary", "sm")}>Replace</PendingButton>
          </ActionForm>
        </div>
      ) : (
        <ActionForm action={connectKeynest} className={card("flex flex-col gap-3 p-4")}>
          <label className="flex flex-col gap-1 text-sm font-medium">
            KeyNest API key
            <input
              name="apiKey"
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              className={inputCompact}
            />
          </label>
          <p className="text-xs text-zinc-500">It is checked with KeyNest before it is saved.</p>
          <div>
            <PendingButton className={button("primary", "sm")}>Connect KeyNest</PendingButton>
          </div>
        </ActionForm>
      )}
    </section>
  );
}
