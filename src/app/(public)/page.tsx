import { LokaAjarSignalHero } from "@/components/landing/LokaAjarSignalHero";
import { ComparisonSection } from "@/components/public/comparison-section";
import { ImpactBandSection } from "@/components/public/impact-band-section";
import { LandingFooter } from "@/components/public/landing-footer";
import { LandingHeader } from "@/components/public/landing-header";
import { PillarsSection } from "@/components/public/pillars-section";
import { PricingSection } from "@/components/public/pricing-section";
import { TrialAndFaqSection } from "@/components/public/trial-and-faq-section";

/**
 * LokaAjar public landing page following PDR-003 Editorial Academic Clarity tokens:
 * Signal-Led Editorial Crowd Hero (GM-01/GM-09) over Warm Paper with flat hairline cards.
 */
export default function LandingPage() {
  return (
    <>
      <LandingHeader />
      <main className="flex-1">
        <LokaAjarSignalHero />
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
