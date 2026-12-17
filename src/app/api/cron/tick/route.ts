import { runAllJobs } from "@/lib/jobs";
import { json } from "@/lib/public";
import { safeEqual } from "@/lib/crypto";

/** Scheduled jobs entry point. Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (secret ? !safeEqual(auth, `Bearer ${secret}`) : process.env.NODE_ENV === "production") {
    return json({ error: "unauthorized" }, 401);
  }
  return json(await runAllJobs());
}
export const GET = handle;
export const POST = handle;
