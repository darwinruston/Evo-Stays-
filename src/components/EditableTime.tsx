"use client";

import type { ReactNode } from "react";
import { useRevealForm } from "@/lib/useRevealForm";
import type { ActionResult } from "@/lib/actionResult";
import { button, inputCompact } from "@/lib/ui";

// A time of day that reads as plain text until "Edit" is clicked, the same way
// as EditableNumberField. `reset` offers to go back to the usual time.
export function EditableTime({
  action,
  value,
  label,
  reset,
  children,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  value: string;
  label: string;
  reset?: string;
  children: ReactNode;
}) {
  const { open, setOpen, error, pending, submit } = useRevealForm(action);

  if (!open) {
    return (
      <span className="flex flex-wrap items-center justify-end gap-2">
        {children}
        <button type="button" onClick={() => setOpen(true)} className={button("ghost", "sm")}>
          Edit
        </button>
      </span>
    );
  }

  return (
    <form action={submit} className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <input name="time" type="time" defaultValue={value} aria-label={label} autoFocus className={`${inputCompact} w-32`} />
        <button type="submit" disabled={pending} className={button("secondary", "sm")}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={button("ghost", "sm")}>
          Cancel
        </button>
      </div>
      {reset && (
        <button type="submit" name="reset" value="1" disabled={pending} className="text-xs text-zinc-500 underline underline-offset-2">
          {reset}
        </button>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}
