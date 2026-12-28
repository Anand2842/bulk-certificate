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
      <p className="text-sm text-muted-foreground">The link may have moved. The certificates, fortunately, are easier to check.</p>
      <Button asChild><Link to="/"><ArrowLeft /> Back to homepage</Link></Button>
    </div>
  </PublicLayout>
);

export default NotFound;
