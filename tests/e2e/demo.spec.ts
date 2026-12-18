import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, label: RegExp) {
  await page.goto("/accedi");
  await page.getByRole("button", { name: label }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function noHorizontalOverflow(page: Page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw).toBeLessThanOrEqual(iw + 1);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await login(page, /Marco Rossi/);
  await page.goto("/dashboard/impostazioni");
  await page.getByRole("button", { name: "Ripristina dati demo" }).click();
  await expect(page.getByText("Dati demo ripristinati")).toBeVisible();
  await page.close();
});

test("owner dashboard home loads on mobile without horizontal scroll", async ({ page }) => {
  await login(page, /Marco Rossi/);
  await expect(page.getByText("Clienti da richiamare")).toBeVisible();
  await expect(page.getByText(/Assistente attivo/)).toBeVisible();
  await noHorizontalOverflow(page);
  for (const p of ["calendario", "richiamate", "storico", "clienti", "servizi", "orari", "impostazioni", "impostazioni/whatsapp", "statistiche"]) {
    await page.goto(`/dashboard/${p}`);
    await expect(page.locator("h1")).toBeVisible();
    await noHorizontalOverflow(page);
  }
});

test("public site: online booking of a cambio olio", async ({ page }) => {
  await page.goto("/officina/officina-demo");
  await noHorizontalOverflow(page);
  await page.getByRole("button", { name: "Cambio olio" }).first().click();
  await page.locator("#prenota button.rounded-lg").first().click();
  await page.getByLabel("Nome *", { exact: true }).fill("Test");
  await page.getByLabel("Cognome *").fill("Ewan");
  await page.getByLabel("Telefono *").fill("3339998877");
  await page.getByLabel("Marca").fill("Fiat");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Prenota" }).click();
  await expect(page.getByTestId("booking-result")).toContainText("Prenotazione confermata");
});

test("public site: AI chat answers opening hours and refuses prices", async ({ page }) => {
  await page.goto("/officina/officina-demo");
  await page.getByTestId("chat-open").click();
  await expect(page.getByTestId("chat-log")).toContainText("assistente virtuale automatico");
  await page.getByTestId("chat-input").fill("Quanto costa il tagliando?");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByTestId("chat-log")).toContainText("Non posso indicare prezzi");
});

test("manual appointment removes the slot from public availability", async ({ page }) => {
  await login(page, /Marco Rossi/);
  await page.goto("/dashboard/calendario/nuovo");
  await page.locator("select[name=service]").selectOption({ label: "Revisione (45 min)" });
  // first day with free slots in the next week
  const slotsRes = await page.request.get("/api/booking/slots?slug=officina-demo&service=revisione");
  const days = (await slotsRes.json()).days as { slots: { start: string }[] }[];
  const first = days[0].slots[0].start as string;
  const date = new Date(first).toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  await page.locator("input[name=date]").fill(date);
  await page.getByRole("button", { name: "Mostra orari liberi" }).click();
  await page.locator(`input[name=slot][value="${first}"]`).check({ force: true });
  await page.getByLabel("Nome", { exact: true }).fill("Cliente");
  await page.getByLabel("Cognome *").fill("Manuale");
  await page.getByLabel("Telefono *").fill("3331112233");
  await page.getByLabel(/Targa/).fill("AA111AA");
  await page.getByRole("button", { name: "Salva appuntamento" }).click();
  await expect(page.getByText("Appuntamento salvato")).toBeVisible();
  const after = (await (await page.request.get("/api/booking/slots?slug=officina-demo&service=revisione")).json()).days as { slots: { start: string }[] }[];
  expect(after.flatMap((d) => d.slots.map((s) => s.start))).not.toContain(first);
});

test("tenant isolation: the other tenant's owner cannot see this workshop's customers", async ({ page }) => {
  await login(page, /Gommista Demo Due/);
  await page.goto("/dashboard/clienti");
  await expect(page.getByText("Cliente Segreto Altro Tenant")).toBeVisible();
  await expect(page.getByText("Giovanni Esposito")).toHaveCount(0);
  await page.goto("/dashboard/storico");
  await expect(page.getByText("Laura Ferri")).toHaveCount(0);
});

test("staff cannot change settings", async ({ page }) => {
  await login(page, /Giulia Verdi/);
  await page.goto("/dashboard/impostazioni");
  await expect(page.getByText("Solo il titolare può modificare")).toBeVisible();
  await expect(page.getByRole("button", { name: "Salva impostazioni" })).toHaveCount(0);
});

test("WhatsApp simulator round-trip", async ({ page }) => {
  await page.goto("/demo/whatsapp");
  await page.getByRole("textbox", { name: /Il tuo numero/ }).fill("+393381230099");
  await page.getByTestId("wa-input").fill("Che orari fate?");
  await page.getByRole("button", { name: "➤" }).click();
  await expect(page.getByTestId("wa-log")).toContainText("Lunedì 08:00–12:00");
});

test("owner adds a closure and removes it again", async ({ page }) => {
  await login(page, /Marco Rossi/);
  await page.goto("/dashboard/orari");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Aggiungi chiusura" }) });
  await form.getByLabel("Dal").fill("2027-02-03");
  await form.getByLabel("Motivo").fill("Inventario e2e");
  await form.getByRole("button", { name: "Aggiungi chiusura" }).click();
  await expect(page.getByText("Inventario e2e")).toBeVisible();
  await page.getByRole("button", { name: /Elimina chiusura mer 3 feb 2027/ }).click();
  await expect(page.getByText("Inventario e2e")).toHaveCount(0);
});

test("WhatsApp settings page never shows a stored token and staff cannot open it", async ({ page }) => {
  await login(page, /Marco Rossi/);
  await page.goto("/dashboard/impostazioni/whatsapp");
  await expect(page.getByRole("heading", { name: "WhatsApp" })).toBeVisible();
  await expect(page.getByLabel("Token di accesso")).toHaveValue("");
  await login(page, /Giulia Verdi/);
  await page.goto("/dashboard/impostazioni/whatsapp");
  await expect(page).toHaveURL(/errore=permessi/);
});
