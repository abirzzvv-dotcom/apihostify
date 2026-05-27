import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetProjects, 
  getGetProjectsQueryKey,
  useCreateProject,
  useDeleteProject,
  useStartProject,
  useStopProject,
  useRestartProject,
} from "@workspace/api-client-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Play, Square, RotateCw, Trash2, Plus, Terminal, AlertCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const createProjectSchema = z.object({
  name: z.string().min(1, "Name is required").regex(/^[a-z0-9-]+$/, "Only lowercase letters, numbers, and hyphens"),
  description: z.string().optional(),
  runtime: z.enum(["nodejs", "python"]),
  entryPoint: z.string().min(1, "Entry point is required (e.g., index.js or main.py)"),
});

type CreateProjectFormValues = z.infer<typeof createProjectSchema>;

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

export default function Projects() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: projects, isLoading } = useGetProjects();
  
  const createProject = useCreateProject();
  const deleteProject = useDeleteProject();
  const startProject = useStartProject();
  const stopProject = useStopProject();
  const restartProject = useRestartProject();
  
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const form = useForm<CreateProjectFormValues>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: {
      name: "",
      description: "",
      runtime: "nodejs",
      entryPoint: "index.js",
    },
  });

  const onSubmit = (data: CreateProjectFormValues) => {
    createProject.mutate({ data }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetProjectsQueryKey() });
        setIsCreateOpen(false);
        form.reset();
        toast({ title: "Project created" });
      },
      onError: (err) => {
        toast({ title: "Failed to create project", description: err.message, variant: "destructive" });
      }
    });
  };

  const handleAction = (projectId: string, action: 'start' | 'stop' | 'restart' | 'delete') => {
    const options = {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetProjectsQueryKey() });
        toast({ title: `Project ${action}ed` });
      },
      onError: (err: any) => {
        toast({ title: `Failed to ${action} project`, description: err.message, variant: "destructive" });
      }
    };

    if (action === 'start') startProject.mutate({ id: projectId }, options);
    else if (action === 'stop') stopProject.mutate({ id: projectId }, options);
    else if (action === 'restart') restartProject.mutate({ id: projectId }, options);
    else if (action === 'delete') {
      if (confirm('Are you sure you want to delete this project?')) {
        deleteProject.mutate({ id: projectId }, options);
      }
    }
  };

  return (
    <MainLayout 
      title="Projects" 
      description="Manage your TermuxHost projects"
    >
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-bold tracking-tight font-mono">All Projects</h2>
        
        <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
          <DialogTrigger asChild>
            <Button className="font-mono uppercase tracking-wider text-xs">
              <Plus className="mr-2 h-4 w-4" /> New Project
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px] border-border bg-card">
            <DialogHeader>
              <DialogTitle className="font-mono text-primary">Create Project</DialogTitle>
              <DialogDescription>
                Deploy a new Node.js or Python application.
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground">Name</FormLabel>
                      <FormControl>
                        <Input placeholder="my-awesome-bot" className="font-mono" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-mono text-xs uppercase text-muted-foreground">Description (Optional)</FormLabel>
                      <FormControl>
                        <Input placeholder="A cool discord bot" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="runtime"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-mono text-xs uppercase text-muted-foreground">Runtime</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger className="font-mono">
                              <SelectValue placeholder="Select runtime" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="nodejs" className="font-mono">Node.js</SelectItem>
                            <SelectItem value="python" className="font-mono">Python</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="entryPoint"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-mono text-xs uppercase text-muted-foreground">Entry Point</FormLabel>
                        <FormControl>
                          <Input placeholder="index.js" className="font-mono" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <DialogFooter className="mt-6">
                  <Button type="submit" disabled={createProject.isPending} className="font-mono uppercase tracking-wider text-xs">
                    {createProject.isPending ? "Creating..." : "Create"}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center p-12">
          <RotateCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : projects?.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-border/50 rounded-lg bg-card/10">
          <Terminal className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-medium">No projects</h3>
          <p className="text-muted-foreground mb-4">You haven't created any projects yet.</p>
          <Button onClick={() => setIsCreateOpen(true)} variant="outline" className="font-mono">
            Create your first project
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects?.map((project) => (
            <Card key={project.id} className="bg-card/50 border-border/50 flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex justify-between items-start mb-2">
                  <StatusBadge status={project.status} />
                  <Badge variant="outline" className="font-mono text-xs">{project.runtime}</Badge>
                </div>
                <CardTitle className="text-xl font-bold truncate">
                  <Link href={`/projects/${project.id}`} className="hover:text-primary transition-colors">
                    {project.name}
                  </Link>
                </CardTitle>
                <div className="text-xs text-muted-foreground font-mono mt-1 flex justify-between">
                  <span>{project.entryPoint}</span>
                  {project.port && <span>Port: {project.port}</span>}
                </div>
              </CardHeader>
              <CardContent className="mt-auto pt-4 flex gap-2 border-t border-border/30">
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="flex-1 font-mono text-xs hover:bg-primary/20 hover:text-primary hover:border-primary/50"
                  onClick={() => handleAction(project.id, 'start')}
                  disabled={project.status === 'running' || project.status === 'installing'}
                >
                  <Play className="h-3 w-3 mr-1" /> Start
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="flex-1 font-mono text-xs hover:bg-orange-500/20 hover:text-orange-500 hover:border-orange-500/50"
                  onClick={() => handleAction(project.id, 'restart')}
                  disabled={project.status !== 'running'}
                >
                  <RotateCw className="h-3 w-3 mr-1" /> Restart
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="flex-1 font-mono text-xs hover:bg-muted-foreground/20"
                  onClick={() => handleAction(project.id, 'stop')}
                  disabled={project.status !== 'running'}
                >
                  <Square className="h-3 w-3 mr-1" /> Stop
                </Button>
                <Button 
                  variant="outline" 
                  size="icon" 
                  className="shrink-0 text-muted-foreground hover:bg-destructive/20 hover:text-destructive hover:border-destructive/50"
                  onClick={() => handleAction(project.id, 'delete')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </MainLayout>
  );
}
