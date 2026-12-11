"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { EditorialSectionBadge } from "@/components/public/editorial-section-badge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { useEditorialGsap } from "@/lib/gsap";
import { cn } from "@/lib/utils";

type BillingCycleMode = "monthly" | "annual";

interface PricingPlan {
  id: string;
  name: string;
  subtitle: string;
  badgeText?: string;
  badgeVariant?: "success" | "brand";
  highlighted?: boolean;
  ctaLabel: string;
  annualPrice: string;
  monthlyPrice: string;
  features: readonly string[];
}

const PRICING_PLANS: readonly PricingPlan[] = [
  {
    id: "UJI_COBA",
    name: "Uji Coba Gratis",
    subtitle: "30 hari untuk seluruh sekolah",
    badgeText: "Tanpa kartu kredit",
    badgeVariant: "success",
    ctaLabel: "Ajukan Uji Coba Gratis 30 Hari",
    annualPrice: "Rp0 / 30 hari",
    monthlyPrice: "Rp0 / 30 hari",
    features: [
      "≤10 akun guru",
      "100 unit AI",
      "Maks 60 peserta ujian serentak",
      "Tanpa tagihan otomatis",
    ],
  },
  {
    id: "HEMAT",
    name: "Paket Hemat",
    subtitle: "Sekolah kecil, SD/MI, atau Bimbel",
    badgeText: "Di bawah batas Rp1 Juta BOS",
    badgeVariant: "success",
    ctaLabel: "Ajukan Uji Coba",
    annualPrice: "Rp990.000/tahun",
    monthlyPrice: "Rp99.000/bulan",
    features: ["≤10 akun guru", "500 unit AI/bln", "Maks 60 peserta ujian serentak"],
  },
  {
    id: "STANDAR",
    name: "Paket Standar",
    subtitle: "Pilihan utama SD, SMP & MTs",
    badgeText: "Populer",
    badgeVariant: "brand",
    highlighted: true,
    ctaLabel: "Ajukan Uji Coba 30 Hari",
    annualPrice: "Rp1.990.000/tahun",
    monthlyPrice: "Rp199.000/bulan",
    features: ["≤25 akun guru", "1.500 unit AI/bln", "Maks 200 peserta ujian serentak"],
  },
  {
    id: "BESAR",
    name: "Paket Sekolah Besar",
    subtitle: "SMA, SMK & sekolah paralel besar",
    ctaLabel: "Ajukan Uji Coba",
    annualPrice: "Rp3.490.000/tahun",
    monthlyPrice: "Rp349.000/bulan",
    features: ["≤50 akun guru", "3.500 unit AI/bln", "Maks 500 peserta ujian serentak"],
  },
] as const;

/**
 * Interactive flat-rate IDR school pricing grid with Monthly/Annual toggle.
 */
export function PricingSection() {
  const [billingCycle, setBillingCycle] = React.useState<BillingCycleMode>("annual");
  const sectionRef = React.useRef<HTMLElement>(null);
  const previousCycleRef = React.useRef<BillingCycleMode>("annual");

  useEditorialGsap(sectionRef, ({ gsap }) => {
    gsap.from(".pricing-card", {
      y: 16,
      opacity: 0,
      duration: 0.5,
      ease: "power2.out",
      stagger: 0.08,
      immediateRender: false,
      clearProps: "transform,opacity",
      scrollTrigger: {
        trigger: sectionRef.current,
        start: "top 85%",
        once: true,
      },
    });
  });

  useEditorialGsap(
    sectionRef,
    ({ gsap }) => {
      if (previousCycleRef.current === billingCycle) {
        return;
      }
      previousCycleRef.current = billingCycle;
      gsap.fromTo(
        ".pricing-amount",
        { opacity: 0.45, y: 4 },
        {
          opacity: 1,
          y: 0,
          duration: 0.28,
          ease: "power2.out",
          clearProps: "transform,opacity",
        }
      );
    },
    billingCycle
  );

  return (
    <section id="harga-sekolah" ref={sectionRef} className="border-hairline bg-canvas border-t">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="flex max-w-xl flex-col items-start gap-3">
            <EditorialSectionBadge number="03" label="Paket Langganan Sekolah" />
            <h2 className="text-text-primary text-2xl font-semibold tracking-tight sm:text-[26px] sm:leading-[34px]">
              Harga datar per sekolah, tanpa biaya per siswa
            </h2>
            <p className="text-text-secondary text-[15px] leading-relaxed text-pretty">
              Satu langganan untuk seluruh guru dan panitia ujian di sekolah Anda.
            </p>
          </div>

          <div
            className="border-hairline bg-elevated inline-flex items-center self-start rounded-md border p-1"
            role="group"
            aria-label="Siklus tagihan"
          >
            <button
              type="button"
              onClick={() => setBillingCycle("monthly")}
              aria-pressed={billingCycle === "monthly"}
              className={cn(
                "min-h-11 cursor-pointer rounded-md px-4 py-2 text-[13px] font-medium transition-colors duration-150",
                billingCycle === "monthly"
                  ? "bg-brand text-primary-foreground font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              )}
            >
              Bulanan
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle("annual")}
              aria-pressed={billingCycle === "annual"}
              className={cn(
                "min-h-11 cursor-pointer rounded-md px-4 py-2 text-[13px] font-medium transition-colors duration-150",
                billingCycle === "annual"
                  ? "bg-brand text-primary-foreground font-semibold"
                  : "text-text-secondary hover:text-text-primary"
              )}
            >
              Tahunan (Hemat 2 Bulan)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRICING_PLANS.map((plan) => (
            <article
              key={plan.id}
              className={cn(
                "pricing-card bg-elevated border-hairline flex h-full flex-col justify-between gap-6 rounded-lg border p-6 shadow-none",
                plan.highlighted && "border-t-brand border-t-2"
              )}
            >
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-text-primary text-lg font-semibold">{plan.name}</h3>
                    <p className="text-text-secondary text-[15px]">{plan.subtitle}</p>
                  </div>
                  {plan.badgeText && (
                    <Badge variant={plan.badgeVariant ?? "default"} className="shrink-0">
                      {plan.badgeText}
                    </Badge>
                  )}
                </div>

                <div className="pricing-amount text-text-primary text-2xl font-bold tracking-tight tabular-nums">
                  {billingCycle === "annual" ? plan.annualPrice : plan.monthlyPrice}
                </div>

                <ul className="border-hairline text-text-primary flex flex-col gap-2.5 border-t pt-4 text-[15px] tabular-nums">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2">
                      <Check className="text-brand h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <footer>
                <a
                  href="#uji-coba"
                  className={cn(
                    buttonVariants({ variant: plan.highlighted ? "default" : "secondary" }),
                    "min-h-11 w-full"
                  )}
                >
                  {plan.ctaLabel}
                </a>
              </footer>
            </article>
          ))}
        </div>

        <p className="text-text-secondary mt-6 text-center text-[13px] font-medium tabular-nums">
          Top-up +100 unit AI Rp25.000 kapan saja.
        </p>
      </div>
    </section>
  );
}
