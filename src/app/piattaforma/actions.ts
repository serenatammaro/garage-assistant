"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkPlatformPassword, clearPlatformCookie, isPlatformUser, setPlatformCookie } from "@/lib/platform-auth";
import { rateLimit } from "@/lib/ratelimit";
import { markReviewed } from "@/lib/unrecognized";

export async function platformLogin(formData: FormData) {
  const rl = await rateLimit("platform-login", 10, 15 * 60_000);
  if (!rl.ok) redirect("/piattaforma?errore=troppi");
  if (!checkPlatformPassword(String(formData.get("password") ?? ""))) redirect("/piattaforma?errore=password");
  await setPlatformCookie();
  redirect("/piattaforma");
}

export async function platformLogout() {
  await clearPlatformCookie();
  redirect("/piattaforma");
}

export async function toggleReviewed(formData: FormData) {
  if (!(await isPlatformUser())) redirect("/piattaforma");
  const id = z.coerce.number().int().positive().parse(formData.get("id"));
  await markReviewed(id, formData.get("reviewed") === "true");
  revalidatePath("/piattaforma");
}
