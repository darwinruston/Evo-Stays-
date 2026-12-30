"use client";

import { useState, useTransition } from "react";
import type { InviteResult } from "@/lib/invites";
import { InviteLinkCard } from "@/components/InviteLinkCard";
import { button, card, input } from "@/lib/ui";

// A cleaning company adding one of its own people: name and email, and they
// get a link to choose their password.
export function AddStaffForm({ action }: { action: (formData: FormData) => Promise<InviteResult> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [made, setMade] = useState<{ link: string; name: string } | null>(null);

  // Sent by hand rather than as the form's action, so a refused entry keeps
  // what was typed.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result && "error" in result) {
          setError(result.error);
          return;
        }
        if (result) setMade({ link: result.inviteLink, name: result.name });
        setOpen(false);
      } catch {
        setError("Something went wrong.");
      }
    });
  }

  if (made) return <InviteLinkCard link={made.link} name={made.name} onDone={() => setMade(null)} />;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={button("primary", "sm")}>
        + Add someone
      </button>
    );
  }

  return (
    <form onSubmit={submit} method="post" className={card("flex w-full max-w-sm flex-col gap-3 p-4")}>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Name
        <input name="name" required autoFocus maxLength={100} className={input} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Email
        <input name="email" type="email" required className={input} />
      </label>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className={button("primary", "sm")}>
          {pending ? "Adding…" : "Add and get link"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={button("ghost", "sm")}>
          Cancel
        </button>
      </div>
    </form>
  );
}
