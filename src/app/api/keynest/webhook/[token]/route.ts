import { NextResponse } from "next/server";
import { prisma, scopedDb } from "@/lib/prisma";
import { syncKeynestCodes } from "@/lib/keynestSync";

// KeyNest calls this when a key moves (see "Webhook" in KeyNest's API V3
// reference). The secret in the address says which company it is for, as the
// notices carry no signature. Only DROPPED matters here: the key is back in a
// store, so any cleaner waiting on it can be given their code at once rather
// than at the next ten minute pass.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const org = token.length >= 32 ? await prisma.organization.findUnique({ where: { keynestWebhookToken: token }, select: { id: true } }) : null;
  if (!org) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  }

  const events = (Array.isArray(body) ? body : [body]).filter(
    (e): e is { EventName: string; KeyId: string | number } =>
      !!e && typeof e === "object" && typeof (e as { EventName?: unknown }).EventName === "string" && (e as { KeyId?: unknown }).KeyId != null,
  );
  const keyIds = [...new Set(events.filter((e) => e.EventName.toUpperCase() === "DROPPED").map((e) => String(e.KeyId)))];

  let booked = 0;
  for (const keyId of keyIds) {
    try {
      booked += await syncKeynestCodes(scopedDb(org.id), org.id, new Date(), keyId);
    } catch (err) {
      // KeyNest should not keep resending because of a problem on our side: the
      // ten minute pass will pick it up.
      console.error(`[keynest webhook] organisation ${org.id}:`, err);
    }
  }
  return NextResponse.json({ ok: true, booked });
}
