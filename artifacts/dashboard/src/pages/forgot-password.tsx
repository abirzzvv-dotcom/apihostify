import { useState } from "react";
import { useLocation } from "wouter";
import { KeyRound, Loader2, CheckCircle, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export default function ForgotPassword() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!email.trim()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      setSent(true);
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setLoading(false);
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
            <CardTitle className="text-xl font-bold font-mono text-primary">Forgot Password</CardTitle>
            <CardDescription>Enter your email to receive a reset code</CardDescription>
          </div>
        </CardHeader>

        <CardContent className="pt-6 space-y-4">
          {sent ? (
            <div className="text-center py-6 space-y-4">
              <CheckCircle className="h-16 w-16 text-primary mx-auto" />
              <div>
                <p className="font-mono font-bold text-primary text-lg">Check your email</p>
                <p className="text-muted-foreground text-sm mt-2">
                  If that email is registered, a reset code has been sent.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => setLocation("/reset-password")}
                className="w-full font-mono"
              >
                Enter Reset Code →
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                  Email Address
                </label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="bg-background/50 font-mono"
                  onKeyDown={(e) => e.key === "Enter" && submit()}
                />
              </div>

              <Button
                onClick={submit}
                disabled={loading || !email.trim()}
                className="w-full font-mono uppercase tracking-wider font-bold"
              >
                {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sending...</> : "Send Reset Code"}
              </Button>
            </>
          )}

          <div className="text-center pt-2">
            <button
              onClick={() => setLocation("/login")}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors font-mono flex items-center gap-1 mx-auto"
            >
              <ArrowLeft className="h-3 w-3" /> Back to login
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
