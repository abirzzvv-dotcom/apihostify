import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { KeyRound, Loader2, CheckCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export default function ResetPassword() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get("code");
    if (urlCode) setCode(urlCode);
  }, []);

  const submit = async () => {
    if (!code.trim() || !newPassword) return;
    if (newPassword !== confirmPassword) {
      setStatus("error");
      setErrorMsg("Passwords do not match");
      return;
    }
    if (newPassword.length < 6) {
      setStatus("error");
      setErrorMsg("Password must be at least 6 characters");
      return;
    }

    setStatus("loading");
    setErrorMsg("");
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), newPassword }),
      });
      const data = await res.json() as { success?: boolean; error?: string };
      if (res.ok && data.success) {
        setStatus("success");
        toast({ title: "Password reset!", description: "You can now log in with your new password." });
        setTimeout(() => setLocation("/login"), 2000);
      } else {
        setStatus("error");
        setErrorMsg(data.error ?? "Reset failed");
      }
    } catch {
      setStatus("error");
      setErrorMsg("Network error. Please try again.");
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border/50 shadow-2xl bg-card/80 backdrop-blur">
        <CardHeader className="text-center space-y-3 pb-6 border-b border-border/50">
          <div className="mx-auto bg-secondary w-16 h-16 rounded-xl flex items-center justify-center border border-border/50">
            <KeyRound className="h-8 w-8 text-primary" />
          </div>
          <div>
            <CardTitle className="text-xl font-bold font-mono text-primary">Reset Password</CardTitle>
            <CardDescription>Enter your reset code and new password</CardDescription>
          </div>
        </CardHeader>

        <CardContent className="pt-6 space-y-4">
          {status === "success" ? (
            <div className="text-center py-6 space-y-4">
              <CheckCircle className="h-16 w-16 text-primary mx-auto" />
              <p className="font-mono font-bold text-primary text-lg">Password Reset!</p>
              <p className="text-muted-foreground text-sm">Redirecting to login...</p>
            </div>
          ) : (
            <>
              {status === "error" && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm">
                  <XCircle className="h-4 w-4 shrink-0" />
                  {errorMsg}
                </div>
              )}

              <div className="space-y-2">
                <label className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Reset Code</label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="bg-background/50 font-mono text-center text-xl tracking-[0.4em] h-12"
                  maxLength={6}
                />
              </div>

              <div className="space-y-2">
                <label className="font-mono text-xs uppercase tracking-wider text-muted-foreground">New Password</label>
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="bg-background/50 font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Confirm Password</label>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="bg-background/50 font-mono"
                  onKeyDown={(e) => e.key === "Enter" && submit()}
                />
              </div>

              <Button
                onClick={submit}
                disabled={status === "loading" || !code || !newPassword || !confirmPassword}
                className="w-full font-mono uppercase tracking-wider font-bold"
              >
                {status === "loading" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Resetting...</> : "Reset Password"}
              </Button>

              <div className="text-center">
                <button
                  onClick={() => setLocation("/forgot-password")}
                  className="text-sm text-muted-foreground hover:text-primary transition-colors font-mono"
                >
                  Request a new code
                </button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
