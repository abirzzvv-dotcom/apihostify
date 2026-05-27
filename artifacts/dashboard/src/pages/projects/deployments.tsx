import { useParams, Link } from "wouter";
import { ArrowLeft, Rocket, Clock, CheckCircle, XCircle, Loader2, RefreshCw } from "lucide-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { getToken } from "@/lib/auth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, format } from "date-fns";

interface Deployment {
  id: string;
  projectId: string;
  trigger: string;
  status: "pending" | "deploying" | "running" | "completed" | "failed";
  startedAt: string;
  finishedAt: string | null;
  exitCode: number | null;
  errorMessage: string | null;
  runtime: string;
  entryPoint: string;
}

function StatusBadge({ status }: { status: Deployment["status"] }) {
  switch (status) {
    case "running":
      return <Badge className="bg-primary/20 text-primary border-primary/50 font-mono text-xs"><div className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse mr-1.5" />Running</Badge>;
    case "completed":
      return <Badge className="bg-green-500/20 text-green-400 border-green-500/30 font-mono text-xs"><CheckCircle className="w-3 h-3 mr-1" />Completed</Badge>;
    case "failed":
      return <Badge className="bg-red-500/20 text-red-400 border-red-500/30 font-mono text-xs"><XCircle className="w-3 h-3 mr-1" />Failed</Badge>;
    case "deploying":
      return <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30 font-mono text-xs"><Loader2 className="w-3 h-3 mr-1 animate-spin" />Deploying</Badge>;
    default:
      return <Badge variant="outline" className="font-mono text-xs text-muted-foreground"><Clock className="w-3 h-3 mr-1" />Pending</Badge>;
  }
}

async function fetchDeployments(projectId: string): Promise<Deployment[]> {
  const token = getToken();
  const res = await fetch(`/api/projects/${projectId}/deployments?limit=20`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Failed to fetch deployments");
  return res.json() as Promise<Deployment[]>;
}

async function triggerDeploy(projectId: string): Promise<{ deploymentId: string }> {
  const token = getToken();
  const res = await fetch(`/api/projects/${projectId}/deploy`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ trigger: "manual" }),
  });
  if (!res.ok) {
    const d = await res.json() as { error?: string };
    throw new Error(d.error ?? "Deploy failed");
  }
  return res.json() as Promise<{ deploymentId: string }>;
}

export default function ProjectDeployments() {
  const params = useParams();
  const projectId = params["id"] as string;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: deployments, isLoading, refetch } = useQuery({
    queryKey: ["deployments", projectId],
    queryFn: () => fetchDeployments(projectId),
    refetchInterval: 5000,
  });

  const deploy = async () => {
    try {
      const result = await triggerDeploy(projectId);
      toast({ title: "Deployment started!", description: `ID: ${result.deploymentId.slice(0, 8)}...` });
      setTimeout(() => refetch(), 1000);
    } catch (err) {
      toast({ title: "Deploy failed", description: String(err), variant: "destructive" });
    }
  };

  return (
    <MainLayout title="Deployments" description="History and status of all deployments">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Link href={`/projects/${projectId}`}>
            <Button variant="ghost" size="sm" className="font-mono text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3 mr-1" /> Back to project
            </Button>
          </Link>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => refetch()} className="font-mono text-xs">
              <RefreshCw className="h-3 w-3 mr-1" /> Refresh
            </Button>
            <Button size="sm" onClick={deploy} className="font-mono text-xs font-bold">
              <Rocket className="h-3 w-3 mr-1" /> Deploy Now
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} className="border-border/50 bg-card/30 animate-pulse">
                <CardContent className="p-4 h-16" />
              </Card>
            ))}
          </div>
        ) : !deployments?.length ? (
          <Card className="border-border/50 border-dashed bg-card/20">
            <CardContent className="p-12 text-center">
              <Rocket className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
              <p className="font-mono text-sm text-muted-foreground">No deployments yet</p>
              <p className="text-xs text-muted-foreground mt-1 mb-4">Deploy your project to see history here</p>
              <Button size="sm" onClick={deploy} className="font-mono text-xs">
                <Rocket className="h-3 w-3 mr-1" /> First Deploy
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {deployments.map((d, i) => (
              <Card key={d.id} className={`border-border/50 transition-colors ${i === 0 ? "bg-card/60" : "bg-card/30"}`}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                        d.status === "running" ? "bg-primary animate-pulse" :
                        d.status === "completed" ? "bg-green-500" :
                        d.status === "failed" ? "bg-red-500" :
                        "bg-muted-foreground"
                      }`} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm text-foreground font-bold">
                            #{deployments.length - i}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {d.id.slice(0, 8)}
                          </span>
                          <StatusBadge status={d.status} />
                          <Badge variant="outline" className="font-mono text-xs text-muted-foreground border-border/50">
                            {d.trigger}
                          </Badge>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground font-mono">
                          {d.runtime} · {d.entryPoint}
                          {d.exitCode !== null && ` · exit ${d.exitCode}`}
                        </div>
                        {d.errorMessage && (
                          <div className="mt-1 text-xs text-red-400 font-mono truncate">
                            {d.errorMessage}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs text-muted-foreground font-mono">
                        {formatDistanceToNow(new Date(d.startedAt), { addSuffix: true })}
                      </div>
                      {d.finishedAt && (
                        <div className="text-xs text-muted-foreground font-mono mt-0.5">
                          {Math.round((new Date(d.finishedAt).getTime() - new Date(d.startedAt).getTime()) / 1000)}s duration
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
