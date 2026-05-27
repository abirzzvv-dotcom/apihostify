import { useGetStats, getGetStatsQueryKey, useGetProjects } from "@workspace/api-client-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Cpu, HardDrive, Terminal, Clock, Server } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "wouter";

function formatUptime(seconds: number) {
  const d = Math.floor(seconds / (3600*24));
  const h = Math.floor(seconds % (3600*24) / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  return `${d}d ${h}h ${m}m`;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export default function Dashboard() {
  const { data: stats, isLoading: statsLoading } = useGetStats({
    query: { queryKey: getGetStatsQueryKey(), refetchInterval: 5000 },
  });

  const { data: projects, isLoading: projectsLoading } = useGetProjects();

  return (
    <MainLayout 
      title="System Overview" 
      description="Real-time performance metrics and active tasks."
    >
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <Card className="bg-card/50 border-border/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">Projects</CardTitle>
            <Terminal className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-8 w-16" />
            ) : (
              <>
                <div className="text-2xl font-bold font-mono">{stats?.projectCount || 0}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  <span className="text-primary">{stats?.runningCount || 0}</span> running
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-border/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">Uptime</CardTitle>
            <Clock className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="text-2xl font-bold font-mono text-blue-500">{formatUptime(stats?.uptime || 0)}</div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-border/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">CPU Load</CardTitle>
            <Cpu className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-2 w-full" />
              </div>
            ) : (
              <>
                <div className="text-2xl font-bold font-mono text-orange-500">{stats?.cpu?.toFixed(1) || 0}%</div>
                <Progress value={stats?.cpu || 0} className="h-1.5 mt-3 [&>div]:bg-orange-500" />
              </>
            )}
          </CardContent>
        </Card>

        <Card className="bg-card/50 border-border/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">Memory</CardTitle>
            <HardDrive className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-2 w-full" />
              </div>
            ) : (
              <>
                <div className="text-2xl font-bold font-mono text-purple-500">{stats?.memoryPercent?.toFixed(1) || 0}%</div>
                <div className="flex items-center justify-between mt-1 mb-1.5">
                  <span className="text-[10px] text-muted-foreground font-mono">{formatBytes(stats?.memoryUsed || 0)}</span>
                  <span className="text-[10px] text-muted-foreground font-mono">{formatBytes(stats?.memoryTotal || 0)}</span>
                </div>
                <Progress value={stats?.memoryPercent || 0} className="h-1.5 [&>div]:bg-purple-500" />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <h2 className="text-xl font-bold tracking-tight mb-4 font-mono">Recent Projects</h2>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {projectsLoading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="bg-card/30 border-border/50">
              <CardContent className="p-6">
                <Skeleton className="h-6 w-3/4 mb-4" />
                <Skeleton className="h-4 w-1/2" />
              </CardContent>
            </Card>
          ))
        ) : projects && projects.length > 0 ? (
          projects.slice(0, 6).map((project) => (
            <Link key={project.id} href={`/projects/${project.id}`}>
              <Card className="bg-card/30 border-border/50 hover:bg-card hover:border-primary/50 transition-all cursor-pointer group">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${project.status === 'running' ? 'bg-primary animate-pulse' : project.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground'}`} />
                      <span className="font-mono text-sm uppercase text-muted-foreground">{project.runtime}</span>
                    </div>
                  </div>
                  <h3 className="text-lg font-bold group-hover:text-primary transition-colors">{project.name}</h3>
                  {project.description && (
                    <p className="text-sm text-muted-foreground mt-1 truncate">{project.description}</p>
                  )}
                </CardContent>
              </Card>
            </Link>
          ))
        ) : (
          <div className="col-span-full py-12 text-center border border-dashed border-border/50 rounded-lg bg-card/10">
            <Server className="h-8 w-8 text-muted-foreground mx-auto mb-3" />
            <h3 className="text-lg font-medium text-foreground">No projects found</h3>
            <p className="text-sm text-muted-foreground mt-1 mb-4">Create your first project to get started.</p>
            <Link href="/projects" className="text-primary font-mono text-sm hover:underline">
              Go to Projects →
            </Link>
          </div>
        )}
      </div>
    </MainLayout>
  );
}
