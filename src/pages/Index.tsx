import { useEffect, useLayoutEffect } from "react";
import { Helmet } from "react-helmet-async";
import { Link, Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import Features from "@/components/landing/Features";
import UseCases from "@/components/landing/UseCases";
import { DesignLibrary } from "@/components/DesignGallery";
import { designLanguages } from "@/lib/certificate-designs";
import HowItWorks from "@/components/landing/HowItWorks";
import Idea from "@/components/landing/Idea";
import { SectionMark } from "@/components/landing/SectionMark";
import PrintDeskSection from "@/components/landing/PrintDeskSection";
import Traceability from "@/components/landing/Traceability";
import Verification from "@/components/landing/Verification";
import { Pricing } from "@/components/landing/Pricing";
import FAQ from "@/components/landing/FAQ";
import Footer from "@/components/landing/Footer";
import { FREE_CERTIFICATES } from "@/lib/pricing";

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Qertiva",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  slogan: "Certificates that prove themselves.",
  description: "Everything around the certificate: certificate templates, bulk QR generation from a CSV or Excel sheet, and traceability. Every certificate carries a unique QR code and code number, verifiable for the lifetime of the certificate.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
};

export default function Index() {
  const { user, loading } = useAuth();

  // scripts/build-site.mjs puts a plain copy of this page in the HTML. It goes once the real one is ready.
  useLayoutEffect(() => {
    if (!loading) document.getElementById("home-static")?.remove();
  }, [loading]);

  useEffect(() => {
    if (loading || user || !window.location.hash) return;
    // A direct fragment visit can arrive before the public page finishes mounting.
    const heading = document.getElementById(window.location.hash.slice(1));
    if (heading?.matches("h1, h2, h3")) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
    }
  }, [loading, user]);

  if (loading) {
    return (
      <div role="status" className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 aria-hidden="true" className="size-8 animate-spin text-primary" />
        <span className="sr-only">Loading Qertiva</span>
      </div>
    );
  }
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="landing-page min-h-screen bg-background">
      <Helmet><script type="application/ld+json">{JSON.stringify(jsonLd)}</script></Helmet>
      <a href="#hero-title" className="sr-only z-50 items-center rounded-lg bg-card px-4 font-bold text-primary focus-visible:not-sr-only focus-visible:fixed focus-visible:left-3 focus-visible:top-2 focus-visible:inline-flex">
        Skip to content
      </a>
      <Navbar />
      <main>
        <Hero />
        <Idea />
        <section aria-labelledby="templates" className="page-width py-20 sm:py-28">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-6 sm:mb-14">
            <div>
              <SectionMark>Certificate templates</SectionMark>
              <h2 id="templates" tabIndex={-1} className="landing-title">Beautiful first. <em>Verifiable always.</em></h2>
            </div>
            <p className="max-w-[21rem] text-lg text-muted-foreground">Start from a design worth framing{designLanguages !== "English" && `, in ${designLanguages}`}. Or bring your own blank template. Your identity stays yours.</p>
          </div>
          <DesignLibrary publicSite />
        </section>
        <HowItWorks />
        <Verification />
        <Traceability />
        <PrintDeskSection />
        <Features />
        <UseCases />
        <Pricing />
        <FAQ />
        <section aria-labelledby="get-started" className="bg-brand-red px-5 py-24 text-center text-white sm:py-36">
          <h2 id="get-started" className="text-[clamp(3.6rem,11vw,10rem)] font-semibold leading-[.95] tracking-[-0.015em]">
            Issue <em className="block font-serif font-medium tracking-normal text-[#FFD9E1]">proof.</em>
          </h2>
          <p className="mx-auto mt-7 max-w-[32rem] text-xl font-medium">Your template, your sheet. {FREE_CERTIFICATES} free certificates every year, QR verification included.</p>
          <Button asChild size="xl" className="mt-9 bg-white text-brand-red-deep hover:bg-brand-paper focus-visible:ring-white focus-visible:ring-offset-brand-red">
            <Link to="/login?mode=signup">Start free</Link>
          </Button>
        </section>
      </main>
      <Footer />
    </div>
  );
}
