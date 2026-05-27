import { useState, useRef, useEffect } from "react";
import { useParams, Link } from "wouter";
import { Terminal, ArrowLeft, Download, Package, Trash2, Play } from "lucide-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { getToken } from "@/lib/auth";

interface TerminalLine {
  type: "input" | "output" | "error" | "info";
  text: string;
  timestamp: Date;
}

function formatLine(line: TerminalLine): { color: string; prefix: string } {
  switch (line.type) {
    case "input":  return { color: "text-primary", prefix: "$ " };
    case "error":  return { color: "text-red-400", prefix: "" };
    case "info":   return { color: "text-blue-400", prefix: "[info] " };
    default:       return { color: "text-gray-300", prefix: "" };
  }
}

export default function ProjectTerminal() {
  const params = useParams();
  const projectId = params["id"] as string;
  const { toast } = useToast();
  const [command, setCommand] = useState("");
  const [lines, setLines] = useState<TerminalLine[]>([
    { type: "info", text: "TermuxHost Terminal — type a command and press Enter", timestamp: new Date() },
    { type: "info", text: "Allowed: ls, cat, echo, node, npm, python, pip, git, curl, grep, find...", timestamp: new Date() },
  ]);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [pkgInput, setPkgInput] = useState("");
  const [pkgRuntime, setPkgRuntime] = useState<"nodejs" | "python">("nodejs");
  const [installing, setInstalling] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  const addLine = (type: TerminalLine["type"], text: string) => {
    setLines((prev) => [...prev, { type, text, timestamp: new Date() }]);
  };

  const exec = async (cmd: string) => {
    if (!cmd.trim() || loading) return;
    const token = getToken();

    addLine("input", cmd);
    setHistory((prev) => [cmd, ...prev.slice(0, 49)]);
    setHistoryIdx(-1);
    setCommand("");
    setLoading(true);

    try {
      const res = await fetch(`/api/projects/${projectId}/terminal/exec`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ command: cmd, timeout: 15000 }),
      });
      const data = await res.json() as { output?: string; stderr?: string; error?: string };

      if (!res.ok) {
        addLine("error", data.error ?? "Command failed");
      } else {
        if (data.output?.trim()) {
          for (const line of data.output.split("\n")) {
            if (line || data.output.endsWith("\n")) addLine("output", line);
          }
        }
        if (data.stderr?.trim()) {
          for (const line of data.stderr.split("\n")) {
            if (line.trim()) addLine("error", line);
          }
        }
        if (!data.output?.trim() && !data.stderr?.trim()) {
          addLine("output", "(no output)");
        }
      }
    } catch {
      addLine("error", "Network error");
    } finally {
      setLoading(false);
    }
  };

  const installPackages = async () => {
    if (!pkgInput.trim() || installing) return;
    const packages = pkgInput.trim().split(/[\s,]+/).filter(Boolean);
    const token = getToken();

    setInstalling(true);
    addLine("info", `Installing ${pkgRuntime === "nodejs" ? "npm" : "pip"} packages: ${packages.join(", ")}`);

    try {
      const res = await fetch(`/api/projects/${projectId}/terminal/install`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ packages, runtime: pkgRuntime }),
      });
      const data = await res.json() as { success?: boolean; output?: string; message?: string; error?: string };

      if (!res.ok || !data.success) {
        addLine("error", data.error ?? "Installation failed");
      } else {
        addLine("info", data.message ?? "Installation complete");
        setPkgInput("");
        toast({ title: "Packages installed!" });
      }
    } catch {
      addLine("error", "Network error during install");
    } finally {
      setInstalling(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      exec(command);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const newIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(newIdx);
      setCommand(history[newIdx] ?? "");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const newIdx = Math.max(historyIdx - 1, -1);
      setHistoryIdx(newIdx);
      setCommand(newIdx === -1 ? "" : (history[newIdx] ?? ""));
    }
  };

  const clearTerminal = () => {
    setLines([{ type: "info", text: "Terminal cleared.", timestamp: new Date() }]);
  };

  return (
    <MainLayout title="Terminal" description={`Project command line — ${projectId.slice(0, 8)}...`}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Link href={`/projects/${projectId}`}>
            <Button variant="ghost" size="sm" className="font-mono text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3 mr-1" /> Back to project
            </Button>
          </Link>
          <Badge variant="outline" className="font-mono text-xs text-primary border-primary/30">
            <Terminal className="h-3 w-3 mr-1" />
            Restricted Shell
          </Badge>
        </div>

        {/* Terminal output */}
        <Card className="border-border/50 bg-card/50">
          <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-primary" />
              <span className="font-mono text-sm text-muted-foreground">Console</span>
            </div>
            <Button variant="ghost" size="icon" onClick={clearTerminal} className="h-6 w-6 text-muted-foreground hover:text-destructive">
              <Trash2 className="h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div
              ref={scrollRef}
              className="bg-[#0a0a0a] h-[400px] overflow-y-auto p-4 font-mono text-sm space-y-0.5"
            >
              {lines.map((line, i) => {
                const { color, prefix } = formatLine(line);
                return (
                  <div key={i} className={`${color} leading-relaxed whitespace-pre-wrap break-all`}>
                    {prefix}{line.text}
                  </div>
                );
              })}
              {loading && (
                <div className="text-primary animate-pulse">...</div>
              )}
            </div>

            {/* Command input */}
            <div className="flex items-center gap-2 p-3 border-t border-border/50 bg-[#0c0c0c]">
              <span className="text-primary font-mono text-sm shrink-0">$</span>
              <Input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="ls -la"
                disabled={loading}
                className="bg-transparent border-0 font-mono text-sm text-gray-200 placeholder:text-muted-foreground/50 focus-visible:ring-0 flex-1 p-0 h-auto"
                autoFocus
              />
              <Button
                size="icon"
                onClick={() => exec(command)}
                disabled={loading || !command.trim()}
                className="h-7 w-7 shrink-0"
              >
                <Play className="h-3 w-3" />
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Package installer */}
        <Card className="border-border/50 bg-card/50">
          <CardHeader className="py-3 px-4 border-b border-border/50">
            <CardTitle className="font-mono text-sm flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              Install Packages
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            <div className="flex gap-2">
              <button
                onClick={() => setPkgRuntime("nodejs")}
                className={`px-3 py-1.5 rounded font-mono text-xs transition-colors border ${
                  pkgRuntime === "nodejs"
                    ? "bg-primary/20 text-primary border-primary/50"
                    : "border-border/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                npm (Node.js)
              </button>
              <button
                onClick={() => setPkgRuntime("python")}
                className={`px-3 py-1.5 rounded font-mono text-xs transition-colors border ${
                  pkgRuntime === "python"
                    ? "bg-primary/20 text-primary border-primary/50"
                    : "border-border/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                pip (Python)
              </button>
            </div>
            <div className="flex gap-2">
              <Input
                value={pkgInput}
                onChange={(e) => setPkgInput(e.target.value)}
                placeholder={pkgRuntime === "nodejs" ? "express axios discord.js" : "flask requests discord.py"}
                className="bg-background/50 font-mono text-sm flex-1"
                onKeyDown={(e) => e.key === "Enter" && installPackages()}
              />
              <Button
                onClick={installPackages}
                disabled={installing || !pkgInput.trim()}
                className="font-mono text-xs"
              >
                {installing ? (
                  <><Download className="h-3 w-3 mr-1 animate-bounce" /> Installing</>
                ) : (
                  <><Download className="h-3 w-3 mr-1" /> Install</>
                )}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground font-mono">
              Separate multiple packages with spaces or commas. Supports discord.js, express, flask, discord.py, and any npm/pip package.
            </p>
          </CardContent>
        </Card>
      </div>
    </MainLayout>
  );
}
