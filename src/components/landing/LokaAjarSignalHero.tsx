"use client";

import * as React from "react";
import gsap from "gsap";
import { BarChart3, Check, CheckCircle2, Smartphone, Sparkles, WifiOff } from "lucide-react";

import {
  CrowdBackdropFigure,
  StudentBackpackFigure,
  StudentPhoneFigure,
  TeacherBatikFigure,
  TeacherHijabFigure,
} from "@/components/landing/illustrations";
import { buttonVariants } from "@/components/ui/button";
import { ensureGsapPlugins } from "@/lib/gsap";
import { cn } from "@/lib/utils";

type ScenarioTone = "success" | "warning" | "brand";

interface HeroScenario {
  tag: string;
  tone: ScenarioTone;
  text: string;
  compose: string;
  Figure: React.ComponentType<{ className?: string }>;
  spotClassName: string;
  calloutClassName: string;
  arcPath: string;
  targetPosition: { left: string; top: string };
}

const TAG_TONE_CLASSES: Record<ScenarioTone, string> = {
  success: "bg-success-bg text-success-fg",
  warning: "bg-warning-bg text-warning-fg",
  brand: "bg-brand-tint text-brand-on-tint",
};

/**
 * Signal-Led Editorial Crowd Hero (GM-01 desktop / GM-09 mobile):
 * - Beacon `LA` sits at the hub of 4 Bezier signal arcs terminating directly in
 *   concentric target rings beside 4 Indonesian school editorial-ink illustrations.
 * - Desktop (>= 1024px) fits cleanly inside 1 viewport with all animations running in-view.
 * - Mobile (< 1024px) renders a lightweight Single-Spotlight stage using CSS transitions only.
 */
const SCENARIOS: readonly HeroScenario[] = [
  {
    tag: "RPM 13/2025",
    tone: "success",
    text: "Prota hingga LKPD siap cetak PDF berkop",
    compose: "Menyusun RPM Fotosintesis & LKPD...",
    Figure: TeacherHijabFigure,
    spotClassName: "left-[5%] h-[66%]",
    calloutClassName: "top-[1%] left-[1%]",
    arcPath: "M 572 30 Q 340 42 216 232",
    targetPosition: { left: "18%", top: "58%" },
  },
  {
    tag: "Tersinkron",
    tone: "success",
    text: "Soal 18/30 · Jawaban aman walau sinyal putus",
    compose: "Menyinkronkan jawaban siswa ke server...",
    Figure: StudentPhoneFigure,
    spotClassName: "left-[28%] h-[60%]",
    calloutClassName: "top-[16%] left-[17%]",
    arcPath: "M 574 38 Q 486 110 444 248",
    targetPosition: { left: "37%", top: "62%" },
  },
  {
    tag: "3-Strike Lock",
    tone: "warning",
    text: "Keluar halaman 3x · Pengawas langsung tahu",
    compose: "Menyiapkan peringatan pelanggaran ujian...",
    Figure: StudentBackpackFigure,
    spotClassName: "right-[28%] h-[60%]",
    calloutClassName: "top-[16%] right-[17%]",
    arcPath: "M 626 38 Q 714 110 756 248",
    targetPosition: { left: "63%", top: "62%" },
  },
  {
    tag: "CTT & e-Rapor",
    tone: "brand",
    text: "Analisis butir P/D & remedial KKTP otomatis",
    compose: "Menghitung analisis CTT & daftar remedial...",
    Figure: TeacherBatikFigure,
    spotClassName: "right-[5%] h-[66%]",
    calloutClassName: "top-[1%] right-[1%]",
    arcPath: "M 628 30 Q 864 42 996 236",
    targetPosition: { left: "83%", top: "59%" },
  },
] as const;

const HERO_TRUST_CAPABILITIES = [
  {
    title: "Tanpa Instalasi Siswa",
    detail: "Akses browser via QR & kode sesi",
    icon: Smartphone,
  },
  {
    title: "Offline Auto-Save",
    detail: "Antrean IndexedDB & 3-strike lock",
    icon: WifiOff,
  },
  {
    title: "Analisis CTT & e-Rapor",
    detail: "Psikometri otomatis, 0 biaya AI",
    icon: BarChart3,
  },
  {
    title: "Tanpa Tagihan Otomatis",
    detail: "Uji coba 30 hari penuh sekolah",
    icon: CheckCircle2,
  },
] as const;

const HEADLINE_PREFIX_WORDS = [
  "Ujian",
  "anti-curang",
  "&",
  "administrasi",
  "guru",
  "dalam",
] as const;

export function LokaAjarSignalHero() {
  const rootRef = React.useRef<HTMLElement>(null);
  const composeTextRef = React.useRef<HTMLSpanElement>(null);
  const orbRefs = React.useRef<Array<SVGCircleElement | null>>([]);
  const [activeIndex, setActiveIndex] = React.useState(0);

  const activeScenario = SCENARIOS[activeIndex];
  const ActiveMobileFigure = activeScenario.Figure;

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    ensureGsapPlugins();
    const mm = gsap.matchMedia();

    // Desktop-only (>= 1024px) in-viewport GSAP choreography; mobile remains 100% GSAP-free.
    mm.add("(prefers-reduced-motion: no-preference) and (min-width: 1024px)", () => {
      let removePointerMove: (() => void) | undefined;

      const ctx = gsap.context(() => {
        // 1. Fast entrance timeline visible immediately in single desktop viewport.
        const entrance = gsap.timeline({ defaults: { ease: "power3.out" } });
        entrance
          .from("[data-hero-kicker]", { y: 10, duration: 0.35, clearProps: "transform" })
          .from(
            "[data-hero-word]",
            { y: 14, duration: 0.42, stagger: 0.035, clearProps: "transform" },
            "-=0.2"
          )
          .from("[data-hero-lead]", { y: 10, duration: 0.38, clearProps: "transform" }, "-=0.25")
          .from(
            "[data-hero-cta]",
            { y: 10, duration: 0.38, stagger: 0.05, clearProps: "transform" },
            "-=0.25"
          )
          .from(
            "[data-beacon-core]",
            { scale: 0.85, duration: 0.42, ease: "back.out(1.6)", clearProps: "transform" },
            "-=0.2"
          )
          .from(
            "[data-stage-crowd]",
            { y: 18, opacity: 0, duration: 0.55, clearProps: "transform,opacity" },
            "-=0.28"
          )
          .from(
            "[data-stage-spotlight]",
            { y: 16, opacity: 0, duration: 0.52, stagger: 0.05, clearProps: "transform,opacity" },
            "-=0.4"
          )
          .from(
            "[data-callout-card]",
            {
              y: 10,
              opacity: 0,
              duration: 0.42,
              stagger: 0.06,
              clearProps: "transform,opacity",
            },
            "-=0.35"
          );

        // 2. Repeating highlighter sweep under "satu ruang kerja."
        gsap
          .timeline({ repeat: -1, repeatDelay: 1.4 })
          .fromTo(
            "[data-highlight-sweep]",
            { scaleX: 0 },
            { scaleX: 1, duration: 0.8, ease: "power2.inOut" }
          )
          .to(
            "[data-highlight-sweep]",
            { scaleX: 0, duration: 0.75, ease: "power2.inOut" },
            "+=1.8"
          );

        // 3. Subtle fine-pointer horizontal parallax on background crowd & callouts only
        //    (keeps foreground characters & signal target rings pixel-locked).
        if (window.matchMedia("(pointer: fine)").matches) {
          const backdropX = gsap.quickTo("[data-pointer-crowd]", "x", {
            duration: 0.7,
            ease: "power3.out",
          });
          const calloutX = gsap.quickTo("[data-pointer-callouts]", "x", {
            duration: 0.7,
            ease: "power3.out",
          });
          const handlePointerMove = (event: PointerEvent) => {
            const rect = root.getBoundingClientRect();
            const nx = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
            backdropX(nx * 14);
            calloutX(nx * -6);
          };
          root.addEventListener("pointermove", handlePointerMove);
          removePointerMove = () => root.removeEventListener("pointermove", handlePointerMove);
        }

        // 4. Gentle ambient breathing drift on background crowd.
        gsap.to("[data-crowd-drift]", {
          y: -2.5,
          duration: 3.2,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
        });

        // 5. Continuous in-viewport signal arc + traveling orb + callout highlight loop.
        const arcs = gsap.utils.toArray<SVGPathElement>("[data-signal-arc]");
        const signalLoop = gsap.timeline({
          repeat: -1,
          repeatDelay: 0.4,
          delay: 0.65,
        });

        arcs.forEach((arc, index) => {
          const orb = orbRefs.current[index];
          const pathLength = typeof arc.getTotalLength === "function" ? arc.getTotalLength() : 420;
          const progress = { t: 0 };

          signalLoop
            .call(() => {
              if (composeTextRef.current) {
                composeTextRef.current.textContent = SCENARIOS[index].compose;
              }
            })
            .set(arc, { strokeDashoffset: 100, opacity: 1 })
            .set(orb, { opacity: 1 })
            .fromTo(
              progress,
              { t: 0 },
              {
                t: 1,
                duration: 0.72,
                ease: "power2.inOut",
                onUpdate: () => {
                  arc.style.strokeDashoffset = String((1 - progress.t) * 100);
                  if (orb && typeof arc.getPointAtLength === "function") {
                    const pt = arc.getPointAtLength(progress.t * pathLength);
                    orb.setAttribute("cx", pt.x.toFixed(1));
                    orb.setAttribute("cy", pt.y.toFixed(1));
                  }
                },
              }
            )
            .to(
              "[data-beacon-core]",
              { scale: 1.07, duration: 0.16, yoyo: true, repeat: 1, ease: "power2.out" },
              "<"
            )
            .to(
              `[data-target-ring='${index}']`,
              { scale: 1.18, duration: 0.22, yoyo: true, repeat: 1, ease: "power2.out" },
              "-=0.06"
            )
            .to(
              `[data-callout-inner='${index}']`,
              {
                y: -2,
                scale: 1.03,
                borderColor: "var(--brand-primary)",
                duration: 0.3,
                ease: "back.out(1.6)",
              },
              "<"
            )
            .to(orb, { opacity: 0, duration: 0.2 }, "+=0.9")
            .to(
              `[data-callout-inner='${index}']`,
              {
                y: 0,
                scale: 1,
                borderColor: "var(--border-hairline)",
                duration: 0.3,
                ease: "power2.out",
              },
              "<"
            )
            .to(arc, { opacity: 0.35, duration: 0.3 }, "<");
        });
      }, root);

      return () => {
        removePointerMove?.();
        ctx.revert();
      };
    });

    return () => mm.revert();
  }, []);

  return (
    <section ref={rootRef} className="border-hairline bg-canvas relative overflow-hidden border-b">
      {/* Desktop single-viewport hero fold (100svh - 64px header) */}
      <div className="lg:flex lg:h-[calc(100svh-4rem)] lg:max-h-[840px] lg:min-h-[600px] lg:flex-col lg:justify-between">
        {/* Top editorial copy block */}
        <div className="mx-auto w-full max-w-[1280px] shrink-0 px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pt-5 xl:pt-7">
          <p
            data-hero-kicker=""
            className="text-brand flex items-center justify-center gap-2 text-center text-[11px] font-semibold tracking-[0.12em] uppercase sm:text-[12px]"
          >
            <span className="bg-brand h-1.5 w-1.5 shrink-0 rounded-full" aria-hidden="true" />
            <span className="hidden sm:inline">Mendukung Permendikdasmen No. 13 Tahun 2025</span>
            <span className="sm:hidden">Permendikdasmen No. 13 Tahun 2025</span>
          </p>

          <h1 className="text-text-primary mx-auto mt-3 max-w-4xl text-center font-serif text-[34px] leading-[1.12] font-normal text-balance sm:text-[42px] lg:mt-3 lg:text-[clamp(38px,4.2vw,62px)] lg:leading-[1.06]">
            {HEADLINE_PREFIX_WORDS.map((word) => (
              <React.Fragment key={word}>
                <span data-hero-word="" className="inline-block">
                  {word}
                </span>{" "}
              </React.Fragment>
            ))}
            <span data-hero-word="" className="relative inline-block italic">
              <span
                data-highlight-sweep=""
                aria-hidden="true"
                className="bg-brand-tint absolute inset-x-0 bottom-[0.06em] h-[0.34em] origin-left"
              />
              <span className="text-brand relative">satu ruang kerja.</span>
            </span>
          </h1>

          <p
            data-hero-lead=""
            className="text-text-secondary mx-auto mt-3 max-w-[650px] text-center text-[15px] leading-relaxed text-pretty lg:mt-3 lg:text-[15.5px] xl:text-[16.5px]"
          >
            Susun Prota hingga RPM terhubung, jalankan CBT ponsel tahan sinyal putus, analisis butir
            soal CTT otomatis, dan ekspor langsung ke e-Rapor.
          </p>

          <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:gap-3 lg:mt-4 xl:mt-5">
            <a
              data-hero-cta=""
              href="#uji-coba"
              className={cn(
                buttonVariants({ size: "lg" }),
                "h-11 min-h-11 w-full rounded-md px-6 text-[15px] sm:w-auto xl:h-12"
              )}
            >
              Ajukan Uji Coba Gratis 30 Hari
            </a>
            <a
              data-hero-cta=""
              href="#fitur"
              className={cn(
                buttonVariants({ variant: "secondary", size: "lg" }),
                "h-11 min-h-11 w-full rounded-md px-6 text-[15px] sm:w-auto xl:h-12"
              )}
            >
              Lihat Cara Kerjanya →
            </a>
          </div>
        </div>

        {/* Desktop unified signal stage (Beacon LA + AI pill + 4 arcs + 4 callouts + crowd) */}
        <div className="relative mx-auto mt-3 hidden w-full max-w-[1260px] flex-1 lg:block lg:max-h-[460px] lg:min-h-[330px]">
          {/* Central LA Beacon at arc origin */}
          <div className="absolute top-0 left-1/2 z-30 -translate-x-1/2">
            <div
              data-beacon-core=""
              className="bg-brand text-primary-foreground relative flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold tracking-wide shadow-sm xl:h-13 xl:w-13 xl:text-base"
            >
              <span
                aria-hidden="true"
                className="border-hairline absolute top-1/2 left-1/2 h-[68px] w-[68px] -translate-x-1/2 -translate-y-1/2 rounded-full border xl:h-[78px] xl:w-[78px]"
              />
              <span
                aria-hidden="true"
                className="border-brand-tint absolute top-1/2 left-1/2 h-[92px] w-[92px] -translate-x-1/2 -translate-y-1/2 rounded-full border xl:h-[104px] xl:w-[104px]"
              />
              <span className="relative">LA</span>
            </div>
          </div>

          {/* Floating AI · Draft-First pill directly beneath LA beacon */}
          <div
            aria-hidden="true"
            className="border-hairline bg-elevated absolute top-[58px] left-1/2 z-40 flex max-w-[324px] -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1.5 shadow-sm xl:top-[66px] xl:max-w-[360px]"
          >
            <span className="bg-brand-tint text-brand-on-tint inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              AI · Draft-First
            </span>
            <span
              ref={composeTextRef}
              className="text-text-secondary truncate text-[12px] whitespace-nowrap xl:text-[13px]"
            >
              {SCENARIOS[0].compose}
            </span>
          </div>

          {/* Background panoramic school crowd */}
          <div
            data-pointer-crowd=""
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center overflow-hidden"
          >
            <div data-stage-crowd="" className="w-full max-w-[1220px]">
              <div data-crowd-drift="" className="opacity-50">
                <CrowdBackdropFigure className="mx-auto max-h-[250px] w-full object-contain object-bottom" />
              </div>
            </div>
          </div>

          {/* Signal arcs + traveling signal orbs (coordinated to 1200x400) */}
          <svg
            viewBox="0 0 1200 400"
            preserveAspectRatio="none"
            fill="none"
            aria-hidden="true"
            focusable="false"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full"
          >
            {SCENARIOS.map((scenario) => (
              <path
                key={`aim-${scenario.tag}`}
                d={scenario.arcPath}
                strokeDasharray="5 5"
                strokeWidth="2"
                className="stroke-brand opacity-35"
              />
            ))}
            {SCENARIOS.map((scenario) => (
              <path
                key={`arc-${scenario.tag}`}
                data-signal-arc=""
                d={scenario.arcPath}
                pathLength={100}
                strokeDasharray={100}
                strokeDashoffset={0}
                strokeWidth="2.4"
                className="stroke-brand opacity-55"
              />
            ))}
            {SCENARIOS.map((scenario, index) => (
              <circle
                key={`orb-${scenario.tag}`}
                ref={(el) => {
                  orbRefs.current[index] = el;
                }}
                cx="600"
                cy="36"
                r="4.5"
                className="fill-brand opacity-0"
              />
            ))}
          </svg>

          {/* 4 foreground spotlight characters */}
          <div className="pointer-events-none absolute inset-0 z-30">
            {SCENARIOS.map((scenario) => {
              const Figure = scenario.Figure;
              return (
                <div
                  key={scenario.tag}
                  data-stage-spotlight=""
                  className={cn("absolute bottom-0 flex items-end", scenario.spotClassName)}
                >
                  <Figure className="h-full w-auto" />
                </div>
              );
            })}
          </div>

          {/* Concentric target rings + emerald check badges at exact SVG endpoints */}
          <div className="pointer-events-none absolute inset-0 z-[35]">
            {SCENARIOS.map((scenario, index) => (
              <span
                key={`target-${scenario.tag}`}
                data-target-ring={index}
                style={{
                  left: scenario.targetPosition.left,
                  top: scenario.targetPosition.top,
                }}
                aria-hidden="true"
                className="border-brand bg-elevated/90 absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-xs"
              >
                <span className="bg-brand h-2 w-2 rounded-full" />
                <span className="bg-success text-primary-foreground border-elevated absolute -top-2 -right-2 flex h-4 w-4 items-center justify-center rounded-full border">
                  <Check className="h-2.5 w-2.5" strokeWidth={3.5} aria-hidden="true" />
                </span>
              </span>
            ))}
          </div>

          {/* 4 floating editorial callout cards */}
          <div data-pointer-callouts="" className="pointer-events-none absolute inset-0 z-40">
            {SCENARIOS.map((scenario, index) => (
              <div
                key={`callout-${scenario.tag}`}
                data-callout-card=""
                className={cn("absolute w-[184px] xl:w-[208px]", scenario.calloutClassName)}
              >
                <div
                  data-callout-inner={index}
                  className="border-hairline bg-elevated rounded-lg border px-3.5 py-2.5 shadow-sm transition-colors"
                >
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold",
                      TAG_TONE_CLASSES[scenario.tone]
                    )}
                  >
                    {scenario.tag}
                  </span>
                  <p className="text-text-secondary mt-1.5 text-xs leading-snug tabular-nums">
                    {scenario.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mobile lightweight Single-Spotlight Stage (GM-09): zero GSAP, pure CSS */}
        <div className="mt-6 flex flex-col items-center px-4 pb-0 sm:px-6 lg:hidden">
          <div className="flex flex-col items-center">
            <div className="bg-brand text-primary-foreground flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold tracking-wide shadow-xs">
              LA
            </div>
            <div aria-hidden="true" className="border-brand/50 h-5 w-px border-l-2 border-dashed" />
          </div>

          <article className="border-hairline bg-elevated w-full max-w-[340px] rounded-lg border px-4 py-3 shadow-sm transition-opacity duration-200">
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold",
                TAG_TONE_CLASSES[activeScenario.tone]
              )}
            >
              {activeScenario.tag}
            </span>
            <p className="text-text-secondary mt-1.5 text-[13px] leading-snug tabular-nums">
              {activeScenario.text}
            </p>
          </article>

          <div
            role="group"
            aria-label="Pilih skenario unggulan"
            className="mt-2 flex items-center justify-center gap-1"
          >
            {SCENARIOS.map((scenario, index) => (
              <button
                key={scenario.tag}
                type="button"
                onClick={() => setActiveIndex(index)}
                aria-label={`Skenario ${scenario.tag}`}
                aria-current={index === activeIndex ? true : undefined}
                className="flex h-11 w-11 cursor-pointer items-center justify-center"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "rounded-full transition-all duration-200",
                    index === activeIndex ? "bg-brand h-2.5 w-7" : "bg-hairline h-2.5 w-2.5"
                  )}
                />
              </button>
            ))}
          </div>

          <div className="mt-1 flex h-[176px] w-full max-w-[320px] items-end justify-center overflow-hidden">
            <ActiveMobileFigure className="h-[172px] w-auto transition-opacity duration-200" />
          </div>
        </div>
      </div>

      {/* Below-the-fold Trust Strip — 4 flat capability cards */}
      <div className="border-hairline border-t">
        <ul
          aria-label="Keunggulan inti LokaAjar"
          className="mx-auto grid max-w-[1280px] grid-cols-1 gap-4 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8"
        >
          {HERO_TRUST_CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.title}
                className="border-hairline bg-elevated flex items-center gap-3 rounded-lg border px-4 py-3"
              >
                <span className="bg-brand-tint text-brand-on-tint flex h-10 w-10 shrink-0 items-center justify-center rounded-md">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="text-text-primary block text-[13px] font-semibold">
                    {item.title}
                  </span>
                  <span className="text-text-secondary block text-xs leading-snug">
                    {item.detail}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
