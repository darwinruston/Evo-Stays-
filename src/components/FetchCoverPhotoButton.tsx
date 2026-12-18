"use client";

import { useState, useTransition } from "react";
import { button } from "@/lib/ui";
import type { ActionResult } from "@/lib/actionResult";

// A plain submit button would drop to the generic error screen on failure
// -- e.g. the PMS genuinely has no photos for this listing, or a download
// just hiccups. The action returns the reason instead (see ActionResult),
// shown inline here, same reasoning as useRevealForm.
export function FetchCoverPhotoButton({
  action,
  providerName,
}: {
  action: () => Promise<ActionResult | { notice: string }>;
  providerName: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          setNotice(null);
          startTransition(async () => {
            try {
              const result = await action();
              if (result && "error" in result) setError(result.error);
              else if (result) setNotice(result.notice);
            } catch {
              setError("Something went wrong.");
            }
          });
        }}
        className={button("secondary", "sm")}
      >
        {pending ? "Fetching…" : `Get all photos from ${providerName}`}
      </button>
      {notice && <p role="status" className="text-xs text-green-700">{notice}</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
