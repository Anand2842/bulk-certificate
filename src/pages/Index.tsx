import { Helmet } from "react-helmet-async";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Loader2 } from "lucide-react";
import Navbar from "@/components/landing/Navbar";
import Hero from "@/components/landing/Hero";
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
  description:
    "Create, issue, and verify certificates at scale with unique QR codes and instant verification.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "INR",
  },
};

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "How does QR code verification work?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Each certificate contains a unique QR code. When scanned, it opens a verification page that confirms the certificate's authenticity, holder name, issue date, and status.",
      },
    },
    {
      "@type": "Question",
      name: "Can I customize which details appear on the verification page?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. During certificate generation, you choose exactly which fields from your spreadsheet are visible after scanning.",
      },
    },
    {
      "@type": "Question",
      name: "Is the verification page branded with my organization?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Absolutely. The verification page displays your organization's name and logo for a professional, white-label experience.",
      },
    },
  ],
};

const Index = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 text-accent animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
        <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>
      </Helmet>
      <Navbar />
      <main>
        <Hero />
        <section id="templates" className="page-width scroll-mt-24 pb-14 sm:pb-20">
          <h2 className="mb-5 text-3xl font-extrabold tracking-tight sm:text-4xl">Find your starting design</h2>
          <DesignGallery publicSite />
        </section>
        <HowItWorks />
        <Pricing />
        <FAQ />
      </main>
      <Footer />
    </div>
  );
};

export default Index;
