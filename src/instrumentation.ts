/**
 * In-process scheduler for local / single-instance deployments (INTERNAL_SCHEDULER=true, default in dev).
 * On Vercel use Vercel Cron → /api/cron/tick instead.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.DEMO_MODE !== "false") {
    // First start: create the fictional demo workshop if the database is empty.
    const { withSystem } = await import("./lib/db");
    const n = await withSystem((tx) => tx.query<{ n: string }>("select count(*) as n from tenants"));
    if (Number(n[0].n) === 0) {
      const { resetDemoData } = await import("./lib/demo/seed");
      await resetDemoData();
      console.log("[demo] dati dimostrativi creati");
    }
  }
  const enabled = process.env.INTERNAL_SCHEDULER ?? (process.env.NODE_ENV === "production" ? "false" : "true");
  if (enabled !== "true") return;
  const { runAllJobs } = await import("./lib/jobs");
  const tick = () => runAllJobs().catch((e) => console.error("[scheduler]", e));
  setTimeout(tick, 15_000);
  setInterval(tick, 5 * 60_000);
}
