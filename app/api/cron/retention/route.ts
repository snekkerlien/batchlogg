import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { deleteOldBugReports } from "@/lib/bugReports/deleteOld";
import { deleteExpiredRecords } from "@/lib/retention/deleteExpiredRecords";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Started every night by Vercel (vercel.json), which sends CRON_SECRET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET is not set, so old records are not deleted");
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { serviceRole } = supabaseServer();
    const removed = { ...(await deleteExpiredRecords(serviceRole)), ...(await deleteOldBugReports(serviceRole)) };
    console.log("Deleted expired records", removed);
    return NextResponse.json({ removed });
  } catch (error) {
    console.error("Could not delete expired records", error);
    return NextResponse.json({ error: "Could not delete expired records" }, { status: 500 });
  }
}
