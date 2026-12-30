import { constants } from "fs";
import { access, mkdir } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { authPrisma, prisma } from "@/lib/prisma";

// Asked every few seconds by the host, to decide whether to send people to
// this copy of the app or restart it. It is public, so it says only yes or no:
// the reason goes to the server log.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Both database logins: the app's own, and the one sign-in uses.
    await prisma.$queryRaw`SELECT 1`;
    await authPrisma.$queryRaw`SELECT 1`;
    // Photo uploads fail if the disk is missing or read-only.
    const storage = path.join(process.cwd(), "storage");
    await mkdir(storage, { recursive: true });
    await access(storage, constants.W_OK);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Health check failed", error);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
