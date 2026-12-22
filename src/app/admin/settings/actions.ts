"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/authz";
import { isCountryCode, isCurrencyCode } from "@/lib/region";
import { logAudit } from "@/lib/audit";
import { parseLeaveChecklist } from "@/lib/leaveChecklist";
import { disconnectXero, listXeroAccounts } from "@/lib/xero";
import { encryptKeynestKey, KeynestError, listKeys } from "@/lib/keynest";
import type { ActionResult } from "@/lib/actionResult";

// Switching a part off only hides it and refuses new work in it: nothing
// already recorded is deleted, so turning it back on brings it all back.
export async function updateModules(formData: FormData) {
  const { session } = await requireAdmin();

  await prisma.organization.update({
    where: { id: session.user.organizationId },
    data: {
      syncEnabled: formData.get("sync") === "on",
      invoicingEnabled: formData.get("invoicing") === "on",
      laundryEnabled: formData.get("laundry") === "on",
      stockEnabled: formData.get("stock") === "on",
    },
  });

  revalidatePath("/admin", "layout");
  revalidatePath("/cleaner", "layout");
}

// The list cleaners answer just before they leave, one item to a line.
export async function updateLeaveChecklist(formData: FormData) {
  const { session } = await requireAdmin();

  const text = formData.get("items");
  if (typeof text !== "string") return;

  await prisma.organization.update({
    where: { id: session.user.organizationId },
    data: { leaveChecklist: parseLeaveChecklist(text) },
  });

  revalidatePath("/admin/settings");
  revalidatePath("/cleaner", "layout");
}

// The country the company works in decides how dates, money and the clock are
// written (see src/lib/region.ts). Changing the currency only changes how
// amounts are written: no recorded amount is converted.
export async function updateRegion(formData: FormData) {
  const { session } = await requireAdmin();

  const country = formData.get("country");
  const currency = formData.get("currency");
  if (!isCountryCode(country) || !isCurrencyCode(currency)) return;

  await prisma.organization.update({
    where: { id: session.user.organizationId },
    data: { country, currency },
  });

  revalidatePath("/admin", "layout");
  revalidatePath("/cleaner", "layout");
  revalidatePath("/linen", "layout");
}

// Which Xero accounts bills are coded to and payments are taken from. Checked
// against Xero's own list, so a tampered form cannot point at an account that
// is not in the company's chart of accounts.
export async function saveXeroAccounts(formData: FormData) {
  const { session, db } = await requireAdmin();
  const expense = formData.get("expenseAccountCode");
  const bank = formData.get("bankAccountId");
  if (typeof expense !== "string" || typeof bank !== "string") return;

  const accounts = await listXeroAccounts(db);
  const expenseOk = expense === "" || accounts.expense.some((a) => a.code === expense);
  const bankOk = bank === "" || accounts.bank.some((a) => a.id === bank);
  if (!expenseOk || !bankOk) return;

  await db.xeroConnection.update({
    where: { organizationId: session.user.organizationId },
    data: { expenseAccountCode: expense || null, bankAccountId: bank || null },
  });
  revalidatePath("/admin/settings");
}

export async function disconnectXeroAction() {
  const { session, db } = await requireAdmin();
  await disconnectXero(db);
  await logAudit(db, {
    actorId: session.user.id,
    entityType: "Staff",
    entityId: session.user.id,
    summary: "Disconnected Xero",
  });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/invoices");
}

// Connects KeyNest with the company's own API key (made on the KeyNest website,
// under your profile once KeyNest has switched API access on). It is tried
// against KeyNest first, so a wrong one is refused here, and then kept
// encrypted: it is never shown again.
export async function connectKeynest(formData: FormData): Promise<ActionResult> {
  const { session } = await requireAdmin();

  const raw = formData.get("apiKey");
  const apiKey = typeof raw === "string" ? raw.trim() : "";
  if (!apiKey) return { error: "Paste your KeyNest API key." };
  if (apiKey.length > 200) return { error: "That does not look like a KeyNest API key." };

  let keys: number;
  try {
    keys = (await listKeys(apiKey)).length;
  } catch (err) {
    return { error: err instanceof KeynestError ? err.message : "Could not check the key with KeyNest." };
  }

  const existing = await prisma.organization.findUnique({
    where: { id: session.user.organizationId },
    select: { keynestWebhookToken: true },
  });
  await prisma.organization.update({
    where: { id: session.user.organizationId },
    data: {
      keynestApiKey: encryptKeynestKey(apiKey),
      // The secret in the address KeyNest is told to send notices to. Made once
      // and kept, so replacing the API key does not break that address.
      keynestWebhookToken: existing?.keynestWebhookToken ?? randomBytes(24).toString("hex"),
    },
  });
  console.log(`[keynest] connected for organisation ${session.user.organizationId} (${keys} keys)`);

  revalidatePath("/admin/settings");
  revalidatePath("/admin/properties", "layout");
}

// Stops new codes being booked. Codes already given out stay on their cleans.
export async function disconnectKeynest(): Promise<ActionResult> {
  const { session } = await requireAdmin();
  await prisma.organization.update({ where: { id: session.user.organizationId }, data: { keynestApiKey: null } });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/properties", "layout");
}
