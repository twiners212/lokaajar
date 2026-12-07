import { ComparisonSection } from "@/components/public/comparison-section";
import { HeroSection } from "@/components/public/hero-section";
import { ImpactBandSection } from "@/components/public/impact-band-section";
import { LandingFooter } from "@/components/public/landing-footer";
import { LandingHeader } from "@/components/public/landing-header";
import { PillarsSection } from "@/components/public/pillars-section";
import { PricingSection } from "@/components/public/pricing-section";
import { TrialAndFaqSection } from "@/components/public/trial-and-faq-section";

/**
 * LokaAjar public landing page following Editorial Academic Clarity (Enterprise Mod 2) tokens.
 */
export default function LandingPage() {
  return (
    <>
      <LandingHeader />
      <main className="flex-1">
        <HeroSection />
        <PillarsSection />
        <ComparisonSection />
        <PricingSection />
        <ImpactBandSection />
        <TrialAndFaqSection />
      </main>
      <LandingFooter />
    </>
  );
}
