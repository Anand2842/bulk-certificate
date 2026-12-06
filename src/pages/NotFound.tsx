import { ArrowLeft, FileQuestion } from "lucide-react";
import { Link } from "react-router-dom";
import { PublicLayout } from "@/components/PublicLayout";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <PublicLayout>
    <div className="space-y-4">
      <span className="grid size-12 place-items-center rounded-xl bg-secondary text-primary"><FileQuestion /></span>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Page not found</h1>
      <p className="text-sm text-muted-foreground">Check the address or return to the CertifyPro home page.</p>
      <Button asChild><Link to="/"><ArrowLeft /> Back to home</Link></Button>
    </div>
  </PublicLayout>
);

export default NotFound;
