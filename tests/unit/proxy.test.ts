import { describe, it, expect, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const req = (path: string, auth?: string) =>
  new NextRequest(`http://localhost:3100${path}`, { headers: auth ? { authorization: auth } : {} });
const basic = (u: string, p: string) => "Basic " + Buffer.from(`${u}:${p}`).toString("base64");

describe("optional site password", () => {
  afterEach(() => {
    delete process.env.GA_SITE_PASSWORD;
  });

  it("is off when no password is configured", () => {
    expect(proxy(req("/dashboard")).status).toBe(200);
  });

  it("protects pages, accepts the right password, keeps provider webhooks reachable", () => {
    process.env.GA_SITE_PASSWORD = "s3gret:with-colon";
    expect(proxy(req("/accedi")).status).toBe(401);
    expect(proxy(req("/accedi", basic("x", "wrong"))).status).toBe(401);
    expect(proxy(req("/accedi", basic("x", "s3gret:with-colon"))).status).toBe(200);
    expect(proxy(req("/api/webhooks/whatsapp")).status).toBe(200);
    expect(proxy(req("/api/voice/events")).status).toBe(200);
    expect(proxy(req("/api/demo/whatsapp")).status).toBe(401);
  });
});
