import { useState } from "react";
import { useLocation, useNavigate, Navigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, MailCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errorMessage } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Separator } from "@/components/ui/separator";
import { PublicLayout } from "@/components/PublicLayout";
import { certificateDesigns } from "@/lib/certificate-designs";
import { POLICIES_APPROVED } from "@/lib/business";

/** The campaign index.html saved on the first visit, if there was one. */
function firstCampaign(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem("qertiva_utm") ?? "{}");
  } catch {
    return {};
  }
}

const googleSignInEnabled = import.meta.env.VITE_GOOGLE_AUTH_ENABLED === "true";

const Login = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const isSignUp = searchParams.get("mode") === "signup";
  const design = certificateDesigns.find((item) => item.id === searchParams.get("design"));
  // Set by ProtectedRoute, so a link from an email still opens its own page after sign-in.
  const from = (useLocation().state as { from?: string } | null)?.from;
  const destination = design ? `/dashboard?design=${design.id}` : from ?? "/dashboard";
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");
  const [emailError, setEmailError] = useState("");
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 text-accent animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to={destination} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setLoading(true);
    const normalizedEmail = email.trim().toLowerCase();

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: { ...firstCampaign(), full_name: name },
            emailRedirectTo: window.location.origin + destination,
          },
        });
        if (error) throw error;
        if (data.session) navigate(destination);
        else setConfirmationEmail(normalizedEmail);
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (error) throw error;
        navigate(destination);
      }
    } catch (error) {
      setFormError(errorMessage(error, "Could not continue. Try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout artwork>
      <div className="space-y-6">
        {isSignUp && confirmationEmail ? (
            <div className="space-y-4" role="status">
              <span className="grid size-12 place-items-center rounded-xl bg-secondary text-primary"><MailCheck /></span>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Check your email</h1>
              <p className="break-words text-sm text-muted-foreground">
                Open the confirmation link sent to <strong>{confirmationEmail}</strong> to finish setting up your account.
              </p>
              <Button variant="outline" onClick={() => setConfirmationEmail("")}>Change email address</Button>
            </div>
          ) : <>
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{isSignUp ? "Create an account" : "Sign in"}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {isSignUp && design ? `Create your account to use ${design.name.toLowerCase()}.` : isSignUp ? "Choose a design and issue your first certificate." : "Open your certificate workspace."}
            </p>
          </div>
          {googleSignInEnabled && <>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={async () => {
              setLoading(true);
              try {
                const { error } = await supabase.auth.signInWithOAuth({
                  provider: "google",
                  options: { redirectTo: window.location.origin + destination },
                });
                if (error) throw error;
              } catch (err: unknown) {
                toast({ title: "Error", description: (err as Error).message, variant: "destructive" });
                setLoading(false);
              }
            }}
            disabled={loading}
          >
            <svg className="h-4 w-4 mr-2" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
            Continue with Google
          </Button>

          <div className="relative">
            <div className="absolute inset-0 flex items-center"><Separator /></div>
            <div className="relative flex justify-center text-xs uppercase"><span className="bg-background px-2 text-muted-foreground">or</span></div>
          </div>
          </>}

          <form className="space-y-4" onSubmit={handleSubmit}>
            {isSignUp && (
              <div className="space-y-2">
                <Label htmlFor="name">Full name</Label>
                <Input id="name" autoComplete="name" placeholder="John Doe" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" placeholder="you@example.com" value={email}
                onChange={(e) => { setEmail(e.target.value); setEmailError(""); }} required
                aria-invalid={!!emailError || undefined} aria-describedby={emailError ? "email-error" : undefined} />
              {emailError && <p id="email-error" role="alert" className="text-sm text-destructive">{emailError}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete={isSignUp ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </div>
            {isSignUp && POLICIES_APPROVED && (
              <p className="text-sm text-muted-foreground">
                By creating an account you agree to our <a href="/terms" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">Terms of Service</a> and{" "}
                <a href="/privacy" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">Privacy Policy</a>.
              </p>
            )}
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <Button className="w-full" type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSignUp ? "Create account" : "Sign in"}
            </Button>
          </form>

          {!isSignUp && (
            <div className="text-center">
              <button
                type="button"
                onClick={async () => {
                  const input = document.getElementById("email") as HTMLInputElement | null;
                  if (!email.trim() || !input?.validity.valid) {
                    setEmailError("Enter a valid email address to get a reset link.");
                    input?.focus();
                    return;
                  }
                  try {
                    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
                      redirectTo: `${window.location.origin}/reset-password`,
                    });
                    if (error) throw error;
                    toast({ title: "Check your email", description: "We sent you a password reset link." });
                  } catch (err: unknown) {
                    toast({ title: "Error", description: (err as Error).message, variant: "destructive" });
                  }
                }}
                className="text-sm text-muted-foreground hover:text-foreground hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
          </>}

          <p className="text-center text-sm text-muted-foreground">
            {isSignUp ? "Already have an account?" : "Don't have an account?"}{" "}
            <button type="button" onClick={() => {
              setConfirmationEmail("");
              setFormError("");
              setEmailError("");
              const next = new URLSearchParams(searchParams);
              if (isSignUp) next.delete("mode");
              else next.set("mode", "signup");
              setSearchParams(next);
            }} className="font-semibold text-primary hover:underline">
              {isSignUp ? "Sign in" : "Sign up"}
            </button>
          </p>
      </div>
    </PublicLayout>
  );
};

export default Login;
