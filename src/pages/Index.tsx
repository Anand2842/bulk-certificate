import { useEffect } from "react";
import { Helmet } from "react-helmet-async";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
import UseCases from "@/components/landing/UseCases";
import { DesignGallery } from "@/components/DesignGallery";
import HowItWorks from "@/components/landing/HowItWorks";
import { Pricing } from "@/components/landing/Pricing";
import FAQ from "@/components/landing/FAQ";
import Footer from "@/components/landing/Footer";

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "CertifyPro",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description: "Create verifiable certificates for conferences, events, and training. Turn a recipient spreadsheet into personalized PDFs with QR verification.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
};

export default function Index() {
  const { user, loading } = useAuth();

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
        <span className="sr-only">Loading CertifyPro</span>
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
        <UseCases />
        <HowItWorks />
        <section aria-labelledby="templates" className="page-width pb-12 sm:pb-16">
          <h2 id="templates" tabIndex={-1} className="landing-title">Certificate templates</h2>
          <p className="mb-5 mt-2 text-muted-foreground sm:mb-7">Choose a design to use when you sign up.</p>
          <DesignGallery publicSite />
        </section>
        <Pricing />
        <FAQ />
        <section aria-labelledby="get-started" className="page-width pb-12 sm:pb-16">
          <div className="flex flex-wrap items-center justify-between gap-5 rounded-3xl bg-[#452379] px-6 py-8 text-white sm:px-10 sm:py-10">
            <h2 id="get-started" className="landing-title max-w-[20ch]">Ready to issue your first certificate?</h2>
            <Button asChild className="rounded-xl bg-white px-5 font-bold text-[#452379] hover:bg-[#eee5ff] focus-visible:ring-white">
              <Link to="/login?mode=signup">Start free <ArrowRight aria-hidden="true" /></Link>
            </Button>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
