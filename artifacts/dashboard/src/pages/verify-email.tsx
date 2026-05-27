import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { TerminalSquare, CheckCircle, XCircle, Loader2, Mail } from "lucide-react";
import { getToken } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export default function VerifyEmail() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  // Pre-fill code from URL ?code=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get("code");
    if (urlCode) setCode(urlCode);
  }, []);

  const verify = async () => {
    if (!code.trim()) return;
    setStatus("loading");
    try {
      const token = getToken();
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json() as { success?: boolean; error?: string };
      if (res.ok && data.success) {
        setStatus("success");
        toast({ title: "Email verified!", description: "Your account is fully verified." });
        setTimeout(() => setLocation("/"), 2000);
      } else {
        setStatus("error");
        setErrorMsg(data.error ?? "Verification failed");
      }
    } catch {
      setStatus("error");
      setErrorMsg("Network error. Please try again.");
    }
  };

  const resend = async () => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json() as { success?: boolean; error?: string };
      if (res.ok) {
        toast({ title: "Verification email sent!", description: "Check your inbox." });
      } else {
        toast({ title: "Error", description: data.error ?? "Failed to resend", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border/50 shadow-2xl bg-card/80 backdrop-blur">
        <CardHeader className="text-center space-y-3 pb-6 border-b border-border/50">
          <div className="mx-auto bg-secondary w-16 h-16 rounded-xl flex items-center justify-center border border-border/50">
            <Mail className="h-8 w-8 text-primary" />
          </div>
          <div>
            <CardTitle className="text-xl font-bold font-mono text-primary">Verify Email</CardTitle>
            <CardDescription>Enter the 6-digit code sent to your email</CardDescription>
          </div>
        </CardHeader>

        <CardContent className="pt-6 space-y-4">
          {status === "success" ? (
            <div className="text-center py-6">
              <CheckCircle className="h-16 w-16 text-primary mx-auto mb-4" />
              <p className="text-primary font-mono text-lg font-bold">Email Verified!</p>
              <p className="text-muted-foreground text-sm mt-1">Redirecting to dashboard...</p>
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
                <label className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                  Verification Code
                </label>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  className="bg-background/50 font-mono text-center text-2xl tracking-[0.5em] h-14"
                  maxLength={6}
                  onKeyDown={(e) => e.key === "Enter" && verify()}
                />
              </div>

              <Button
                onClick={verify}
                disabled={status === "loading" || code.length < 6}
                className="w-full font-mono uppercase tracking-wider font-bold"
              >
                {status === "loading" ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Verifying...</>
                ) : (
                  "Verify Email"
                )}
              </Button>

              <div className="text-center pt-2">
                <button
                  onClick={resend}
                  className="text-sm text-muted-foreground hover:text-primary transition-colors font-mono"
                >
                  Didn't receive it? Resend code
                </button>
              </div>

              <div className="text-center">
                <button
                  onClick={() => setLocation("/")}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  Skip for now →
                </button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
