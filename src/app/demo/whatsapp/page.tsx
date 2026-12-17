import Link from "next/link";
import { WhatsAppSim } from "@/components/whatsapp-sim";
import { DemoBanner } from "@/components/ui";
import { DEMO_SLUG } from "@/lib/demo/seed";

export default function WaDemo() {
  return (
    <>
      <DemoBanner />
      <main className="px-4 py-6">
        <div className="mx-auto mb-4 max-w-md">
          <Link href="/demo" className="text-sm text-blue-700 underline">‹ Demo</Link>
          <h1 className="text-2xl font-bold">WhatsApp simulato</h1>
        </div>
        <WhatsAppSim slug={DEMO_SLUG} />
      </main>
    </>
  );
}
