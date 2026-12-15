"use client";

import { useState, type ReactNode } from "react";
import { button } from "@/lib/ui";

// The last thing before check-out: one short list of what to leave topped up and
// out for guests, and an "I've got it" button. The rest of the step (notes and
// the check-out button) comes up once it is pressed. Sends a hidden field the
// server checks, so it cannot be skipped by going round the screen.
export function LeaveGate({ items, children }: { items: string[]; children: ReactNode }) {
  const [got, setGot] = useState(false);

  if (!got) {
    return (
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-sm font-medium">Before you leave</h2>
          <p className="mt-0.5 text-sm text-zinc-600">Make sure these are topped up or left out for the guests.</p>
        </div>
        <ul className="flex flex-col gap-1.5 text-sm text-zinc-700">
          {items.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 rounded border border-black/20" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{item}</span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setGot(true)} className={`w-full ${button("primary", "lg")}`}>
          I&apos;ve got it
        </button>
      </div>
    );
  }

  return (
    <>
      <input type="hidden" name="suppliesChecked" value="1" />
      {children}
    </>
  );
}
