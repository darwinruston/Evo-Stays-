"use client";

import { button } from "@/lib/ui";

// "All" and "None" for a form's list of tick boxes with the given name.
export function TickAll({ name }: { name: string }) {
  function set(form: HTMLFormElement | null, checked: boolean) {
    form?.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`).forEach((box) => {
      box.checked = checked;
    });
  }
  return (
    <div className="flex gap-2">
      <button type="button" onClick={(e) => set(e.currentTarget.form, true)} className={button("secondary", "sm")}>
        Tick all
      </button>
      <button type="button" onClick={(e) => set(e.currentTarget.form, false)} className={button("secondary", "sm")}>
        Untick all
      </button>
    </div>
  );
}
