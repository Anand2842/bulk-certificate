import { ArrowLeft, FileQuestion } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { PublicLayout } from "@/components/PublicLayout";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <PublicLayout>
    <Helmet><title>Page not found | Qertiva</title><meta name="robots" content="noindex" /></Helmet>
    <div className="space-y-4">
      <span className="grid size-12 place-items-center rounded-xl bg-secondary text-primary"><FileQuestion /></span>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">This page cannot be verified.</h1>
      <p className="text-sm text-muted-foreground">The link may have moved. Here is where most people are going.</p>
      <ul className="divide-y border-y text-sm font-semibold">
        <li><Link to="/verify" className="block py-3 hover:underline">Check a certificate</Link></li>
        <li><a href="/certificate-templates" className="block py-3 hover:underline">Choose a certificate design</a></li>
        <li><Link to="/login" className="block py-3 hover:underline">Sign in to your workspace</Link></li>
        <li><a href="/help" className="block py-3 hover:underline">Read the help guides</a></li>
      </ul>
      <Button asChild variant="outline"><Link to="/"><ArrowLeft /> Back to homepage</Link></Button>
    </div>
  </PublicLayout>
);

export default NotFound;
