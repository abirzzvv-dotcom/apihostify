import { useState, useEffect, useRef } from "react";
import { useParams, Link } from "wouter";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { 
  useGetProject, 
  getGetProjectQueryKey,
  useGetProjectEnv,
  getGetProjectEnvQueryKey,
  useSetProjectEnv,
  useStartProject,
  useStopProject,
  useRestartProject,
  useListProjectFiles,
  useWriteProjectFile
} from "@workspace/api-client-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Play, Square, RotateCw, AlertCircle, Terminal, Folder, File as FileIcon, ArrowLeft, Save, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

function StatusBadge({ status }: { status: string }) {
  if (status === 'running') {
    return <Badge className="bg-primary/20 text-primary hover:bg-primary/30 border-primary/50 font-mono"><div className="w-2 h-2 rounded-full bg-primary animate-pulse mr-2" />Running</Badge>;
  }
  if (status === 'error') {
    return <Badge variant="destructive" className="font-mono"><AlertCircle className="w-3 h-3 mr-1" />Error</Badge>;
  }
  if (status === 'installing') {
    return <Badge className="bg-blue-500/20 text-blue-500 border-blue-500/50 font-mono"><RotateCw className="w-3 h-3 mr-1 animate-spin" />Installing</Badge>;
  }
  return <Badge variant="secondary" className="font-mono text-muted-foreground"><Square className="w-3 h-3 mr-1" />Stopped</Badge>;
}

function LogViewer({ projectId }: { projectId: string }) {
  const [logs, setLogs] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    // Clear logs when project changes
    setLogs([]);
    
    const wsUrl = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/ws/logs/${projectId}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string);
        // LogLine shape: { id, projectId, level, message, timestamp }
        const ts = new Date(data.timestamp).toISOString().split('T')[1]?.slice(0, -1) ?? '';
        const formattedLog = `[${ts}] [${String(data.level ?? 'info').toUpperCase()}] ${data.message ?? event.data}`;
        setLogs(prev => [...prev, formattedLog].slice(-1000));
      } catch {
        setLogs(prev => [...prev, event.data as string].slice(-1000));
      }
    };

    return () => {
      ws.close();
    };
  }, [projectId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div className="bg-[#0c0c0c] border border-border/50 rounded-lg overflow-hidden h-[500px] flex flex-col font-mono">
      <div className="bg-muted px-4 py-2 border-b border-border/50 flex justify-between items-center text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <Terminal className="h-3 w-3" />
          <span>Live Console Output</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          Connected
        </div>
      </div>
      <ScrollArea className="flex-1 p-4" ref={scrollRef}>
        {logs.length === 0 ? (
          <div className="text-muted-foreground italic opacity-50">Waiting for logs...</div>
        ) : (
          <div className="space-y-1 text-sm whitespace-pre-wrap font-mono">
            {logs.map((log, i) => (
              <div key={i} className={`${log.includes('[ERROR]') || log.includes('[STDERR]') ? 'text-red-400' : log.includes('[WARN]') ? 'text-yellow-400' : 'text-gray-300'}`}>
                {log}
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

function EnvEditor({ projectId }: { projectId: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: env } = useGetProjectEnv(projectId);
  const setEnv = useSetProjectEnv();
  
  const [localEnv, setLocalEnv] = useState<{key: string, value: string}[]>([]);

  useEffect(() => {
    if (env) {
      setLocalEnv(Object.entries(env).map(([key, value]) => ({ key, value: String(value) })));
    }
  }, [env]);

  const handleSave = () => {
    const envObj = localEnv.reduce((acc, { key, value }) => {
      if (key.trim()) acc[key.trim()] = value;
      return acc;
    }, {} as Record<string, string>);

    setEnv.mutate({ id: projectId, data: envObj }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetProjectEnvQueryKey(projectId) });
        toast({ title: "Environment variables saved" });
      },
      onError: (err) => {
        toast({ title: "Failed to save", description: err.message, variant: "destructive" });
      }
    });
  };

  const addVar = () => setLocalEnv([...localEnv, { key: "", value: "" }]);
  const removeVar = (index: number) => setLocalEnv(localEnv.filter((_, i) => i !== index));
  const updateVar = (index: number, field: 'key' | 'value', val: string) => {
    const newEnv = [...localEnv];
    newEnv[index][field] = val;
    setLocalEnv(newEnv);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center mb-4">
        <p className="text-sm text-muted-foreground">Manage environment variables for this project.</p>
        <Button size="sm" onClick={handleSave} disabled={setEnv.isPending} className="font-mono text-xs uppercase tracking-wider">
          <Save className="h-3 w-3 mr-2" /> Save Changes
        </Button>
      </div>

      <div className="space-y-2">
        {localEnv.map((v, i) => (
          <div key={i} className="flex gap-2 items-center">
            <Input 
              value={v.key} 
              onChange={(e) => updateVar(i, 'key', e.target.value)} 
              placeholder="KEY" 
              className="font-mono uppercase bg-background/50 flex-1"
            />
            <span className="text-muted-foreground font-mono">=</span>
            <Input 
              value={v.value} 
              onChange={(e) => updateVar(i, 'value', e.target.value)} 
              placeholder="value" 
              className="font-mono bg-background/50 flex-2"
            />
            <Button variant="ghost" size="icon" onClick={() => removeVar(i)} className="text-muted-foreground hover:text-destructive shrink-0">
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
      </div>
      
      <Button variant="outline" size="sm" onClick={addVar} className="mt-4 font-mono text-xs border-dashed text-muted-foreground">
        <Plus className="h-3 w-3 mr-2" /> Add Variable
      </Button>
    </div>
  );
}

function FileBrowser({ projectId }: { projectId: string }) {
  const [currentPath, setCurrentPath] = useState("/");
  const { data: files, isLoading } = useListProjectFiles(projectId, { path: currentPath });
  
  // Custom fetch to read files directly since we don't have a specific read hook ready with nice API
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [isEditing, setIsEditing] = useState(false);
  
  const writeFile = useWriteProjectFile();
  const { toast } = useToast();

  const handleOpenFile = async (path: string) => {
    try {
      const res = await fetch(`/api/projects/${projectId}/files/read?path=${encodeURIComponent(path)}`);
      const data = await res.json();
      setFileContent(data.content);
      setSelectedFile(path);
      setIsEditing(false);
    } catch (e) {
      toast({ title: "Failed to read file", variant: "destructive" });
    }
  };

  const handleSaveFile = () => {
    if (!selectedFile) return;
    writeFile.mutate({ id: projectId, data: { path: selectedFile, content: fileContent } }, {
      onSuccess: () => {
        setIsEditing(false);
        toast({ title: "File saved successfully" });
      },
      onError: (err) => {
        toast({ title: "Failed to save file", description: err.message, variant: "destructive" });
      }
    });
  };

  if (selectedFile) {
    return (
      <div className="flex flex-col h-[500px] border border-border/50 rounded-lg overflow-hidden bg-card">
        <div className="bg-muted px-4 py-2 border-b border-border/50 flex justify-between items-center">
          <div className="flex items-center gap-2 font-mono text-sm">
            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setSelectedFile(null)}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            {selectedFile}
          </div>
          <div>
            {!isEditing ? (
              <Button size="sm" variant="outline" onClick={() => setIsEditing(true)} className="h-7 text-xs font-mono">Edit</Button>
            ) : (
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setIsEditing(false)} className="h-7 text-xs font-mono">Cancel</Button>
                <Button size="sm" onClick={handleSaveFile} disabled={writeFile.isPending} className="h-7 text-xs font-mono"><Save className="h-3 w-3 mr-1" /> Save</Button>
              </div>
            )}
          </div>
        </div>
        <div className="flex-1 bg-[#0c0c0c] p-0">
          <textarea
            className="w-full h-full bg-transparent text-gray-300 font-mono p-4 resize-none focus:outline-none focus:ring-0 text-sm"
            value={fileContent}
            onChange={(e) => setFileContent(e.target.value)}
            disabled={!isEditing}
            spellCheck={false}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="border border-border/50 rounded-lg overflow-hidden bg-card">
      <div className="bg-muted px-4 py-2 border-b border-border/50 font-mono text-sm flex items-center gap-2">
        {currentPath ? (
          <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => {
            const parts = currentPath.split('/');
            parts.pop();
            setCurrentPath(parts.join('/'));
          }}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
        ) : (
          <Folder className="h-4 w-4 text-primary shrink-0" />
        )}
        <span className="truncate">{currentPath || '/ (Root)'}</span>
      </div>
      <ScrollArea className="h-[400px]">
        {isLoading ? (
          <div className="p-4 text-center text-muted-foreground text-sm font-mono">Loading...</div>
        ) : files?.length === 0 ? (
          <div className="p-4 text-center text-muted-foreground text-sm font-mono">Empty directory</div>
        ) : (
          <div className="flex flex-col">
            {files?.sort((a, b) => {
              if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name);
              return a.isDirectory ? -1 : 1;
            }).map((file, i) => (
              <button
                key={i}
                className="flex items-center gap-3 px-4 py-2 hover:bg-muted/50 text-left font-mono text-sm border-b border-border/10 last:border-0 transition-colors"
                onClick={() => {
                  if (file.isDirectory) {
                    setCurrentPath(file.path);
                  } else {
                    handleOpenFile(file.path);
                  }
                }}
              >
                {file.isDirectory ? (
                  <Folder className="h-4 w-4 text-blue-400 shrink-0" />
                ) : (
                  <FileIcon className="h-4 w-4 text-gray-400 shrink-0" />
                )}
                <span className="flex-1 truncate">{file.name}</span>
                {!file.isDirectory && file.size != null && (
                  <span className="text-xs text-muted-foreground shrink-0">{Math.round(file.size / 1024)} KB</span>
                )}
              </button>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

export default function ProjectDetail() {
  const params = useParams();
  const id = params.id as string;
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: project, isLoading } = useGetProject(id, { query: { queryKey: getGetProjectQueryKey(id), refetchInterval: 5000 } });
  
  const startProject = useStartProject();
  const stopProject = useStopProject();
  const restartProject = useRestartProject();

  const handleAction = (action: 'start' | 'stop' | 'restart') => {
    const options = {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetProjectQueryKey(id) });
        toast({ title: `Project ${action}ed` });
      },
      onError: (err: any) => {
        toast({ title: `Failed to ${action} project`, description: err.message, variant: "destructive" });
      }
    };

    if (action === 'start') startProject.mutate({ id }, options);
    else if (action === 'stop') stopProject.mutate({ id }, options);
    else if (action === 'restart') restartProject.mutate({ id }, options);
  };

  if (isLoading || !project) {
    return (
      <MainLayout>
        <div className="animate-pulse flex space-x-4">
          <div className="flex-1 space-y-6 py-1">
            <div className="h-8 bg-muted rounded w-1/4"></div>
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-4">
                <div className="h-24 bg-muted rounded col-span-1"></div>
                <div className="h-24 bg-muted rounded col-span-2"></div>
              </div>
              <div className="h-64 bg-muted rounded"></div>
            </div>
          </div>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/projects">
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight font-mono">{project.name}</h1>
            {project.description && <p className="text-sm text-muted-foreground">{project.description}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={project.status} />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-4 mb-6">
        <Card className="md:col-span-1 bg-card/50 border-border/50">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">Info</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <div className="text-xs text-muted-foreground mb-1">Runtime</div>
              <Badge variant="outline" className="font-mono">{project.runtime}</Badge>
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1">Entry Point</div>
              <div className="font-mono text-sm bg-background/50 p-1 px-2 rounded border border-border/50 break-all">{project.entryPoint}</div>
            </div>
            {project.port && (
              <div>
                <div className="text-xs text-muted-foreground mb-1">Port</div>
                <div className="font-mono text-sm">{project.port}</div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="md:col-span-3 bg-card/50 border-border/50">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-medium text-muted-foreground font-mono uppercase">Controls</CardTitle>
          </CardHeader>
          <CardContent className="flex gap-4">
            <Button 
              className="flex-1 font-mono hover:bg-primary/90 text-primary-foreground bg-primary shadow-[0_0_15px_rgba(22,163,74,0.3)]"
              onClick={() => handleAction('start')}
              disabled={project.status === 'running' || project.status === 'installing' || startProject.isPending}
            >
              <Play className="h-4 w-4 mr-2" /> Start
            </Button>
            <Button 
              variant="outline"
              className="flex-1 font-mono hover:bg-orange-500/20 hover:text-orange-500 hover:border-orange-500/50"
              onClick={() => handleAction('restart')}
              disabled={project.status !== 'running' || restartProject.isPending}
            >
              <RotateCw className="h-4 w-4 mr-2" /> Restart
            </Button>
            <Button 
              variant="outline"
              className="flex-1 font-mono hover:bg-destructive/20 hover:text-destructive hover:border-destructive/50"
              onClick={() => handleAction('stop')}
              disabled={project.status !== 'running' || stopProject.isPending}
            >
              <Square className="h-4 w-4 mr-2" /> Stop
            </Button>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="logs" className="w-full">
        <TabsList className="bg-card/50 border border-border/50 p-1 mb-6">
          <TabsTrigger value="logs" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/20 data-[state=active]:text-primary">Console Logs</TabsTrigger>
          <TabsTrigger value="files" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/20 data-[state=active]:text-primary">Files</TabsTrigger>
          <TabsTrigger value="env" className="font-mono text-xs uppercase tracking-wider data-[state=active]:bg-primary/20 data-[state=active]:text-primary">Environment</TabsTrigger>
        </TabsList>
        <TabsContent value="logs" className="m-0">
          <LogViewer projectId={id} />
        </TabsContent>
        <TabsContent value="files" className="m-0">
          <FileBrowser projectId={id} />
        </TabsContent>
        <TabsContent value="env" className="m-0">
          <Card className="bg-card/50 border-border/50">
            <CardContent className="pt-6">
              <EnvEditor projectId={id} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

    </MainLayout>
  );
}
