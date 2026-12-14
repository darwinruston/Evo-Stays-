"use client";

import { PendingButton } from "@/components/PendingButton";
import { button } from "@/lib/ui";

// The two ways of clearing the ticked cleans. Both ask first, as "done" can't
// be taken back.
export function ClearOverdueButtons() {
  function confirmFirst(e: React.MouseEvent<HTMLButtonElement>, what: string) {
    const ticked = e.currentTarget.form?.querySelectorAll('input[name="cleanId"]:checked').length ?? 0;
    // With nothing ticked the form says so itself.
    if (ticked === 0) return;
    if (!window.confirm(`${what} ${ticked} ${ticked === 1 ? "clean" : "cleans"}?`)) e.preventDefault();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <PendingButton
        name="outcome"
        value="done"
        onClick={(e) => confirmFirst(e, "Mark as done, which can't be undone:")}
        className={button("primary", "sm")}
      >
        They were done
      </PendingButton>
      <PendingButton name="outcome" value="cancelled" onClick={(e) => confirmFirst(e, "Cancel")} className={button("secondary", "sm")}>
        They didn&apos;t happen
      </PendingButton>
    </div>
  );
}
