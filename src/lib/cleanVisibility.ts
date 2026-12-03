// A clean the office is still asking about, or has removed, because the same
// guest is staying on (see src/lib/stayOn.ts). Cleaners and linen companies
// never see one: every query made on their behalf spreads this in.
export const SHOWN_TO_CLEANERS: { stayOn: { notIn: ("ASK" | "REMOVED")[] } } = {
  stayOn: { notIn: ["ASK", "REMOVED"] },
};
