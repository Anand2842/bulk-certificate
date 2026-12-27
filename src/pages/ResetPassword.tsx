import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { openedFromRecoveryLink } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { errorMessage } from "@/lib/utils";

const ResetPassword = () => {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [formError, setFormError] = useState("");
  const [linkStatus, setLinkStatus] = useState<"checking" | "ready" | "invalid">("checking");
  const ready = linkStatus === "ready";
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setLinkStatus("ready");
    });
    void supabase.auth.initialize().then(async ({ error }) => {
      if (error || !openedFromRecoveryLink) {
        if (mounted) setLinkStatus(status => status === "ready" ? status : "invalid");
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (mounted) setLinkStatus(session ? "ready" : "invalid");
    });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (password !== confirm) {
      setConfirmError("Passwords must match.");
      document.getElementById("confirm")?.focus();
      return;
    }
    if (password.length < 6) {
      toast({ title: "Password too short", description: "Minimum 6 characters.", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast({ title: "Password updated", description: "You can now sign in with your new password." });
      navigate("/dashboard");
    } catch (error) {
      setFormError(errorMessage(error, "Could not update your password."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout artwork>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Reset password</h1>
          {ready && <p className="mt-2 text-sm text-muted-foreground">Choose a new password for your account.</p>}
        </div>

        {linkStatus === "invalid" ? (
          <div className="space-y-4" role="alert">
            <p className="text-sm text-muted-foreground">This reset link is invalid or expired. Request a new link from the sign-in page.</p>
            <Button asChild variant="outline">
              <Link to="/login">Back to sign in</Link>
            </Button>
          </div>
        ) : !ready ? (
          <div role="status" className="text-center text-sm text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin mx-auto mb-3" />
            Verifying reset link…
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="password">New Password</Label>
              <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => { setPassword(e.target.value); setConfirmError(""); }} required minLength={6} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm">Confirm Password</Label>
              <Input id="confirm" type="password" autoComplete="new-password" value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setConfirmError(""); }} required minLength={6}
                aria-invalid={!!confirmError || undefined} aria-describedby={confirmError ? "confirm-error" : undefined} />
              {confirmError && <p id="confirm-error" role="alert" className="text-sm text-destructive">{confirmError}</p>}
            </div>
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <Button className="w-full" type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Update Password
            </Button>
          </form>
        )}
      </div>
    </PublicLayout>
  );
};

export default ResetPassword;
