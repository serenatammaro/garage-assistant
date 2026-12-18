"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { joinName } from "@/lib/names";
import { clearSession, demoLoginEnabled, requireSession, setSessionCookie } from "@/lib/auth";
import { one, withSystem, withTenant } from "@/lib/db";
import { BookingError, bookAppointment, rescheduleAppointment, setAppointmentStatus, syncAppointmentToCalendar } from "@/lib/booking/appointments";
import { updateCallback, createCallback } from "@/lib/callbacks";
import { setUrgentStatus } from "@/lib/urgent";
import { audit, addEvent, startInteraction, updateInteraction, addMessage } from "@/lib/history";
import { resetDemoData, DEMO_SLUG } from "@/lib/demo/seed";
import { currentTenant, updateTenantSettings, TenantSettingsSchema } from "@/lib/tenants";
import { runTenantJobs } from "@/lib/jobs";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};

// ------------------------------------------------------------- auth
export async function demoLogin(formData: FormData) {
  if (!demoLoginEnabled()) throw new Error("Demo login disabilitato");
  const email = str(formData, "email");
  const row = await withSystem((tx) =>
    one<{ user_id: string; tenant_id: string }>(
      tx,
      `select m.user_id, m.tenant_id from memberships m join app_users u on u.id = m.user_id
       join tenants t on t.id = m.tenant_id where u.email = $1 and t.is_demo`,
      [email],
    ),
  );
  if (!row) redirect("/accedi?errore=utente");
  await setSessionCookie(row.user_id, row.tenant_id);
  redirect("/dashboard");
}

export async function logout() {
  await clearSession();
  redirect("/accedi");
}

// ------------------------------------------------------------- appointments
export async function createManualAppointment(formData: FormData) {
  const s = await requireSession();
  const date = str(formData, "date");
  const custom = str(formData, "custom_time");
  const time = custom ?? str(formData, "slot");
  const tz = await withTenant(s.tenantId, async (tx) => (await currentTenant(tx)).timezone);
  const { DateTime } = await import("luxon");
  const start = time?.includes("T") ? time : DateTime.fromISO(`${date}T${time}`, { zone: tz }).toUTC().toISO();
  const back = `/dashboard/calendario/nuovo?service=${str(formData, "serviceId") ?? ""}&date=${date ?? ""}`;
  let id: string;
  try {
    const r = await withTenant(s.tenantId, async (tx) => {
      const r = await bookAppointment(
        tx,
        {
          serviceId: str(formData, "serviceId")!,
          start: start!,
          customer: { firstName: str(formData, "first_name") ?? undefined, lastName: str(formData, "last_name")!, phone: str(formData, "phone")!, email: str(formData, "email") },
          vehicle: { make: str(formData, "make"), model: str(formData, "model"), plate: str(formData, "plate") },
          source: "manual",
          idempotencyKey: str(formData, "idem")!,
          notes: str(formData, "notes"),
          allowOverride: !!custom && formData.get("override") === "on",
        },
        { type: "user", id: s.userId },
      );
      const it = await startInteraction(tx, { channel: "manual" });
      await addEvent(tx, it.id, "appointment.confirmed", { appointment_id: r.appointment.id, by: s.displayName });
      await updateInteraction(tx, it.id, {
        appointment_id: r.appointment.id, customer_id: r.appointment.customer_id, outcome: "booked", resolution_status: "resolved",
        category: "booking", summary: `Appuntamento inserito manualmente da ${s.displayName}.`, agent: "staff",
      });
      await tx.query("update interactions set ended_at = now(), duration_seconds = 0 where id = $1", [it.id]);
      return r;
    });
    id = r.appointment.id;
  } catch (e) {
    const msg = e instanceof BookingError ? e.message : e instanceof z.ZodError ? "Dati non validi: controlla nome, telefono e targa" : "Errore imprevisto";
    redirect(`${back}&errore=${encodeURIComponent(msg)}`);
  }
  await syncAppointmentToCalendar(s.tenantId, id);
  revalidatePath("/dashboard");
  redirect(`/dashboard/calendario?date=${date}&ok=1`);
}

export async function changeAppointmentStatus(formData: FormData) {
  const s = await requireSession();
  const id = str(formData, "id")!;
  const status = z.enum(["confirmed", "cancelled", "completed", "no_show"]).parse(str(formData, "status"));
  await withTenant(s.tenantId, (tx) => setAppointmentStatus(tx, id, status, { type: "user", id: s.userId }));
  await syncAppointmentToCalendar(s.tenantId, id);
  revalidatePath("/dashboard", "layout");
}

export async function moveAppointment(formData: FormData) {
  const s = await requireSession();
  const id = str(formData, "id")!;
  const { DateTime } = await import("luxon");
  const tz = await withTenant(s.tenantId, async (tx) => (await currentTenant(tx)).timezone);
  const start = DateTime.fromISO(`${str(formData, "date")}T${str(formData, "time")}`, { zone: tz }).toUTC().toISO()!;
  try {
    await withTenant(s.tenantId, (tx) => rescheduleAppointment(tx, id, start, { type: "user", id: s.userId }, { allowOverride: true }));
  } catch (e) {
    redirect(`/dashboard/calendario?errore=${encodeURIComponent((e as Error).message)}`);
  }
  await syncAppointmentToCalendar(s.tenantId, id);
  revalidatePath("/dashboard", "layout");
}

// ------------------------------------------------------------- callbacks & urgent
export async function setCallbackStatus(formData: FormData) {
  const s = await requireSession();
  await withTenant(s.tenantId, (tx) =>
    updateCallback(
      tx,
      str(formData, "id")!,
      {
        status: (str(formData, "status") ?? undefined) as never,
        resolution_notes: str(formData, "notes"),
        ...(formData.has("employee") ? { assigned_employee_id: str(formData, "employee") } : {}),
      },
      { type: "user", id: s.userId },
    ),
  );
  revalidatePath("/dashboard", "layout");
}

export async function createManualCallback(formData: FormData) {
  const s = await requireSession();
  try {
    await withTenant(s.tenantId, async (tx) => {
      const it = await startInteraction(tx, { channel: "manual" });
      await addMessage(tx, it.id, "staff", str(formData, "reason") ?? "");
      await createCallback(
        tx,
        { name: str(formData, "name"), phone: str(formData, "phone")!, reason: str(formData, "reason")!, channel: "manual", priority: (str(formData, "priority") ?? "normal") as never, interactionId: it.id },
        { type: "user", id: s.userId },
      );
      await updateInteraction(tx, it.id, { outcome: "callback", category: "callback", summary: `Richiamata registrata manualmente da ${s.displayName}.`, agent: "staff" });
      await tx.query("update interactions set ended_at = now(), duration_seconds = 0 where id = $1", [it.id]);
    });
  } catch {
    redirect("/dashboard/richiamate?errore=Dati%20non%20validi");
  }
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/richiamate?ok=1");
}

export async function changeUrgentStatus(formData: FormData) {
  const s = await requireSession();
  await withTenant(s.tenantId, (tx) =>
    setUrgentStatus(tx, str(formData, "id")!, z.enum(["acknowledged", "resolved"]).parse(str(formData, "status")), { type: "user", id: s.userId }),
  );
  revalidatePath("/dashboard", "layout");
}

export async function markNotificationsRead() {
  const s = await requireSession();
  await withTenant(s.tenantId, (tx) => tx.query("update notifications set read_at = now() where read_at is null and channel = 'dashboard'"));
  revalidatePath("/dashboard", "layout");
}

// ------------------------------------------------------------- settings (owner/admin)
export async function toggleReceptionist(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const field = z.enum(["receptionist_enabled", "auto_booking_enabled"]).parse(str(formData, "field"));
  const value = str(formData, "value") === "true";
  await withTenant(s.tenantId, async (tx) => {
    await tx.query(`update tenants set ${field} = $1 where id = app_current_tenant()`, [value]);
    await audit(tx, { type: "user", id: s.userId }, `settings.${field}`, "tenant", s.tenantId, { value });
  });
  revalidatePath("/dashboard", "layout");
}

const TimeList = z.string().transform((v) => v.split(/[ ,;]+/).filter(Boolean)).pipe(z.array(z.string().regex(/^\d{2}:\d{2}$/)));

export async function saveSettings(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const mode = z.enum(["unanswered", "after_hours", "full"]).parse(str(formData, "receptionist_mode"));
  const maxDay = z.coerce.number().int().min(0).max(200).parse(str(formData, "max_appointments_per_day"));
  const lead = z.coerce.number().int().min(0).max(10080).parse(str(formData, "min_lead_minutes"));
  const address = z.string().trim().max(120).parse(str(formData, "address") ?? "") || null;
  const city = z.string().trim().max(80).parse(str(formData, "city") ?? "") || null;
  try {
    await withTenant(s.tenantId, async (tx) => {
      await tx.query("update tenants set receptionist_mode = $1, max_appointments_per_day = $2, min_lead_minutes = $3, address = $4, city = $5 where id = app_current_tenant()", [mode, maxDay, lead, address, city]);
      await updateTenantSettings(tx, (cur) =>
        TenantSettingsSchema.parse({
          ...cur,
          notifications: {
            ...cur.notifications,
            owner_phone: str(formData, "owner_phone") ?? undefined,
            owner_email: str(formData, "owner_email") ?? undefined,
            preferred_channel: str(formData, "preferred_channel"),
            fallback_channel: str(formData, "fallback_channel"),
            urgent_immediate: formData.get("urgent_immediate") === "on",
            summary_times: TimeList.parse(str(formData, "summary_times") ?? ""),
            callback_reminder_minutes: Number(str(formData, "callback_reminder_minutes") ?? 60),
          },
          privacy: {
            ...cur.privacy,
            store_transcripts: formData.get("store_transcripts") === "on",
            retention_days: Number(str(formData, "retention_days") ?? 90),
          },
          usage_limits: {
            monthly_budget_eur: Number(str(formData, "monthly_budget_eur") ?? 20),
            ai_requests_per_day: Number(str(formData, "ai_requests_per_day") ?? 300),
          },
          interrupted_call_callback: formData.get("interrupted_call_callback") === "on",
          assistant_name: str(formData, "assistant_name") ?? "",
          owner_name: str(formData, "owner_name") ?? "",
        }),
      );
      await audit(tx, { type: "user", id: s.userId }, "settings.updated", "tenant", s.tenantId);
    });
  } catch {
    redirect("/dashboard/impostazioni?errore=Valori%20non%20validi");
  }
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/impostazioni?ok=1");
}

export async function saveService(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const id = str(formData, "id")!;
  const v = z
    .object({
      duration_minutes: z.coerce.number().int().min(5).max(2400),
      max_per_day: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(0).max(100)]),
      collection_note: z.string().max(300),
    })
    .parse({ duration_minutes: str(formData, "duration_minutes"), max_per_day: str(formData, "max_per_day") ?? "", collection_note: str(formData, "collection_note") ?? "" });
  const auto = formData.get("auto_booking") === "on";
  const approval = formData.get("requires_approval") === "on";
  const active = formData.get("active") === "on";
  await withTenant(s.tenantId, async (tx) => {
    await tx.query(
      `update services set duration_minutes = $2, max_per_day = $3, collection_note = $4, auto_booking = $5, requires_approval = $6, active = $7, is_demo_value = false where id = $1`,
      [id, v.duration_minutes, v.max_per_day, v.collection_note || null, auto, approval, active],
    );
    await audit(tx, { type: "user", id: s.userId }, "service.updated", "service", id, { ...v, auto, approval, active });
  });
  revalidatePath("/dashboard/servizi");
  redirect("/dashboard/servizi?ok=1");
}

// ------------------------------------------------------------- demo controls
export async function setDemoFailure(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const key = z.enum(["fail_calendar", "fail_whatsapp", "fail_ai", "fail_notifications"]).parse(str(formData, "key"));
  await withTenant(s.tenantId, async (tx) => {
    const t = await currentTenant(tx);
    if (!t.is_demo) throw new Error("Solo in demo");
    await updateTenantSettings(tx, (cur) => ({ ...cur, demo: { ...cur.demo, [key]: str(formData, "value") === "true" } }));
  });
  revalidatePath("/dashboard", "layout");
}

export async function resetDemo() {
  const s = await requireSession(["owner", "admin"]);
  const isDemo = await withTenant(s.tenantId, async (tx) => (await currentTenant(tx)).is_demo);
  if (!isDemo) throw new Error("Reset consentito solo per il tenant demo");
  await resetDemoData();
  const row = await withSystem((tx) =>
    one<{ user_id: string; tenant_id: string }>(
      tx,
      "select m.user_id, m.tenant_id from memberships m join app_users u on u.id = m.user_id join tenants t on t.id = m.tenant_id where u.email = $1 and t.slug = $2",
      [s.email, DEMO_SLUG],
    ),
  );
  if (row) await setSessionCookie(row.user_id, row.tenant_id);
  redirect("/dashboard?reset=1");
}

export async function runJobsNow() {
  const s = await requireSession(["owner", "admin"]);
  await runTenantJobs(s.tenantId);
  revalidatePath("/dashboard", "layout");
}

// ------------------------------------------------------------- opening hours, closures, blocked periods
export async function saveHours(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const { saveOpeningHours } = await import("@/lib/schedule");
  const days = [1, 2, 3, 4, 5, 6, 7].map((d) => ({
    weekday: d,
    open: formData.get(`open_${d}`) === "on",
    opens: str(formData, `opens_${d}`) ?? undefined,
    closes: str(formData, `closes_${d}`) ?? undefined,
    break_start: str(formData, `bs_${d}`) ?? undefined,
    break_end: str(formData, `be_${d}`) ?? undefined,
  }));
  let err: string | null = null;
  try {
    await withTenant(s.tenantId, async (tx) => {
      await saveOpeningHours(tx, days);
      await audit(tx, { type: "user", id: s.userId }, "opening_hours.updated", "tenant", s.tenantId, { days });
    });
  } catch (e) {
    err = e instanceof z.ZodError ? e.issues[0]?.message ?? "Valori non validi" : "Valori non validi";
  }
  revalidatePath("/dashboard", "layout");
  redirect(err ? `/dashboard/orari?errore=${encodeURIComponent(err)}` : "/dashboard/orari?ok=1");
}

export async function scheduleChange(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const sch = await import("@/lib/schedule");
  const op = z.enum(["add_closure", "del_closure", "add_block", "del_block"]).parse(str(formData, "op"));
  let err: string | null = null;
  try {
    await withTenant(s.tenantId, async (tx) => {
      const actor = { type: "user" as const, id: s.userId };
      if (op === "add_closure") {
        const id = await sch.addClosure(tx, { starts_on: str(formData, "starts_on") ?? "", ends_on: str(formData, "ends_on") ?? str(formData, "starts_on") ?? "", reason: str(formData, "reason") ?? undefined });
        await audit(tx, actor, "closure.created", "closure", id);
      } else if (op === "add_block") {
        const tz = (await currentTenant(tx)).timezone;
        const id = await sch.addBlockedPeriod(tx, tz, { date: str(formData, "date") ?? "", from: str(formData, "from") ?? "", to: str(formData, "to") ?? "", reason: str(formData, "reason") ?? undefined });
        await audit(tx, actor, "blocked_period.created", "blocked_period", id);
      } else if (op === "del_closure") {
        await sch.deleteClosure(tx, str(formData, "id") ?? "");
        await audit(tx, actor, "closure.deleted", "closure", str(formData, "id"));
      } else {
        await sch.deleteBlockedPeriod(tx, str(formData, "id") ?? "");
        await audit(tx, actor, "blocked_period.deleted", "blocked_period", str(formData, "id"));
      }
    });
  } catch (e) {
    err = e instanceof z.ZodError ? e.issues[0]?.message ?? "Valori non validi" : "Operazione non riuscita";
  }
  revalidatePath("/dashboard", "layout");
  redirect(err ? `/dashboard/orari?errore=${encodeURIComponent(err)}` : "/dashboard/orari?ok=1");
}

// ------------------------------------------------------------- Customer name (first name / surname)
export async function updateCustomerName(formData: FormData) {
  const s = await requireSession(["owner", "admin", "staff"]);
  const id = z.uuid().parse(str(formData, "id"));
  const parsed = z
    .object({ first: z.string().trim().max(60), last: z.string().trim().min(1).max(60) })
    .safeParse({ first: str(formData, "first_name") ?? "", last: str(formData, "last_name") ?? "" });
  if (!parsed.success) redirect(`/dashboard/clienti/${id}?errore=${encodeURIComponent("Il cognome è obbligatorio")}`);
  const first = parsed.data.first || null;
  await withTenant(s.tenantId, async (tx) => {
    await tx.query("update customers set first_name = $2, last_name = $3, name = $4 where id = $1", [id, first, parsed.data.last, joinName(first, parsed.data.last)]);
    await audit(tx, { type: "user", id: s.userId }, "customer.name_updated", "customer", id);
  });
  revalidatePath("/dashboard/clienti");
  redirect(`/dashboard/clienti/${id}?ok=1`);
}

// ------------------------------------------------------------- GDPR: customer erasure (owner/admin)
export async function eraseCustomerAction(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const id = z.uuid().parse(str(formData, "id"));
  if (str(formData, "confirm")?.toUpperCase() !== "CANCELLA") redirect(`/dashboard/clienti/${id}?errore=${encodeURIComponent("Scrivi CANCELLA per confermare")}`);
  const { eraseCustomer } = await import("@/lib/privacy");
  await withTenant(s.tenantId, async (tx) => {
    if (await eraseCustomer(tx, id)) await audit(tx, { type: "user", id: s.userId }, "customer.erased", "customer", id);
  });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/clienti?cancellato=1");
}

export async function erasePhoneAction(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  if (str(formData, "confirm")?.toUpperCase() !== "CANCELLA") redirect(`/dashboard/impostazioni?errore=${encodeURIComponent("Scrivi CANCELLA per confermare")}`);
  const { eraseByPhone } = await import("@/lib/privacy");
  const ok = await withTenant(s.tenantId, async (tx) => {
    const done = await eraseByPhone(tx, str(formData, "phone") ?? "");
    if (done) await audit(tx, { type: "user", id: s.userId }, "privacy.phone_erased", "tenant", s.tenantId);
    return done;
  });
  revalidatePath("/dashboard", "layout");
  redirect(ok ? "/dashboard/impostazioni?ok=1" : `/dashboard/impostazioni?errore=${encodeURIComponent("Numero non valido")}`);
}

// ------------------------------------------------------------- WhatsApp Cloud API connection (owner/admin)
export async function connectWhatsAppAction(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const wa = await import("@/lib/integrations/whatsapp/connect");
  const back = "/dashboard/impostazioni/whatsapp";
  const input = { phoneNumberId: str(formData, "phoneNumberId") ?? "", accessToken: str(formData, "accessToken") ?? "", displayNumber: str(formData, "displayNumber") ?? undefined };
  const parsed = wa.ConnectSchema.safeParse(input);
  if (!parsed.success) redirect(`${back}?errore=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Dati non validi")}`);
  if (await wa.numberUsedElsewhere(parsed.data.phoneNumberId, s.tenantId)) redirect(`${back}?errore=${encodeURIComponent("Questo numero è già collegato a un'altra officina")}`);
  await withTenant(s.tenantId, async (tx) => {
    await wa.connectWhatsApp(tx, parsed.data);
    await audit(tx, { type: "user", id: s.userId }, "integration.whatsapp_connected", "integration", "whatsapp", { phoneNumberId: parsed.data.phoneNumberId });
  });
  revalidatePath("/dashboard", "layout");
  redirect(`${back}?ok=collegato`);
}

export async function disconnectWhatsAppAction() {
  const s = await requireSession(["owner", "admin"]);
  const { disconnectWhatsApp } = await import("@/lib/integrations/whatsapp/connect");
  await withTenant(s.tenantId, async (tx) => {
    await disconnectWhatsApp(tx);
    await audit(tx, { type: "user", id: s.userId }, "integration.whatsapp_disconnected", "integration", "whatsapp");
  });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/impostazioni/whatsapp?ok=scollegato");
}

/** Sends one test message to the number the owner types (must be an allowed recipient on Meta test numbers). */
export async function sendWhatsAppTestAction(formData: FormData) {
  const s = await requireSession(["owner", "admin"]);
  const { PhoneSchema } = await import("@/lib/booking/appointments");
  const { sendMessage } = await import("@/lib/integrations/messaging");
  const back = "/dashboard/impostazioni/whatsapp";
  const to = PhoneSchema.safeParse(str(formData, "to") ?? "");
  if (!to.success) redirect(`${back}?errore=${encodeURIComponent("Numero non valido: usa il formato +39…")}`);
  const { allowRecipient } = await import("@/lib/integrations/whatsapp/connect");
  const dest = to.data.startsWith("+") ? to.data : `+39${to.data}`;
  const res = await withTenant(s.tenantId, async (tx) => {
    const t = await currentTenant(tx);
    await allowRecipient(tx, dest);
    const r = await sendMessage(tx, t, "whatsapp", dest, `Messaggio di prova da GarageAssistant per ${t.name}. Se lo leggi, l'invio funziona. Rispondi "ciao" per provare l'assistente.`);
    await audit(tx, { type: "user", id: s.userId }, "integration.whatsapp_test", "integration", "whatsapp", { ok: r.ok, simulated: r.simulated });
    return r;
  });
  redirect(res.ok ? `${back}?ok=${res.simulated ? "simulato" : "inviato"}` : `${back}?errore=${encodeURIComponent(res.error ?? "Invio non riuscito")}`);
}
