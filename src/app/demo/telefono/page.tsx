import Link from "next/link";
import { PhoneSim } from "@/components/phone-sim";
import { DemoBanner } from "@/components/ui";
import { DEMO_SLUG } from "@/lib/demo/seed";

export default function PhoneDemo() {
  return (
    <>
      <DemoBanner />
      <main className="px-4 py-6">
        <div className="mx-auto mb-4 max-w-md">
          <Link href="/demo" className="text-sm text-blue-700 underline">‹ Demo</Link>
          <h1 className="text-2xl font-bold">Telefonata simulata</h1>
          <p className="text-sm text-slate-600">Voce nel browser (riconoscimento e sintesi vocale del browser, gratuiti). Nessun numero reale coinvolto.</p>
        </div>
        <PhoneSim slug={DEMO_SLUG} />
      </main>
    </>
  );
}
