"use client";

import { useRevealForm } from "@/lib/useRevealForm";
import type { ActionResult } from "@/lib/actionResult";
import { button } from "@/lib/ui";

// An on/off setting that reads as plain text until "Edit" is clicked, the same
// way as EditableNumberField: once saved it goes back to looking saved, rather
// than sitting open as though nothing had happened.
export function EditableToggle({
  fieldName,
  action,
  value,
  label,
  onText,
  offText,
  children,
}: {
  fieldName: string;
  action: (formData: FormData) => Promise<ActionResult>;
  value: boolean;
  label: string;
  onText: string;
  offText: string;
  // Anything else saved with the switch, shown while editing.
  children?: React.ReactNode;
}) {
  const { open, setOpen, error, pending, submit } = useRevealForm(action);

  if (!open) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm">{value ? onText : offText}</span>
        <button type="button" onClick={() => setOpen(true)} className={button("ghost", "sm")}>
          Edit
        </button>
      </div>
    );
  }

  return (
    <form action={submit} className="flex flex-col items-start gap-2">
      <label className="flex items-center gap-2 text-sm text-zinc-600">
        <input type="checkbox" name={fieldName} defaultChecked={value} className="h-4 w-4 accent-teal-700" />
        {label}
      </label>
      {children}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className={button("secondary", "sm")}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={button("ghost", "sm")}>
          Cancel
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}
