import { useState, useEffect, useRef } from "react";
import { useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetApiKeys, 
  getGetApiKeysQueryKey,
  useCreateApiKey,
  useDeleteApiKey
} from "@workspace/api-client-react";
import { MainLayout } from "@/components/layout/main-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Plus, Trash2, Copy, Check } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const createKeySchema = z.object({
  name: z.string().min(1, "Name is required"),
});

export default function Settings() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: apiKeys, isLoading } = useGetApiKeys();
  
  const createApiKey = useCreateApiKey();
  const deleteApiKey = useDeleteApiKey();
  
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const form = useForm<z.infer<typeof createKeySchema>>({
    resolver: zodResolver(createKeySchema),
    defaultValues: {
      name: "",
    },
  });

  const onSubmit = (data: z.infer<typeof createKeySchema>) => {
    createApiKey.mutate({ data }, {
      onSuccess: (res) => {
        queryClient.invalidateQueries({ queryKey: getGetApiKeysQueryKey() });
        setNewKey(res.key);
        form.reset();
        toast({ title: "API Key created" });
      },
      onError: (err) => {
        toast({ title: "Failed to create API key", description: err.message, variant: "destructive" });
      }
    });
  };

  const handleDelete = (id: string) => {
    if (confirm('Are you sure you want to delete this API key? Any applications using it will lose access.')) {
      deleteApiKey.mutate({ id }, {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetApiKeysQueryKey() });
          toast({ title: "API Key deleted" });
        },
        onError: (err) => {
          toast({ title: "Failed to delete API key", description: err.message, variant: "destructive" });
        }
      });
    }
  };

  const copyToClipboard = () => {
    if (newKey) {
      navigator.clipboard.writeText(newKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({ title: "Copied to clipboard" });
    }
  };

  return (
    <MainLayout 
      title="Settings" 
      description="Manage API keys and account settings"
    >
      <Card className="bg-card/50 border-border/50">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="font-mono flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" /> API Keys
            </CardTitle>
            <CardDescription className="mt-1">
              API keys allow external applications to access the TermuxHost API on your behalf.
            </CardDescription>
          </div>
          <Dialog open={isCreateOpen} onOpenChange={(open) => {
            setIsCreateOpen(open);
            if (!open) setNewKey(null);
          }}>
            <DialogTrigger asChild>
              <Button className="font-mono uppercase tracking-wider text-xs">
                <Plus className="mr-2 h-4 w-4" /> Generate Key
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px] border-border bg-card">
              <DialogHeader>
                <DialogTitle className="font-mono text-primary">Generate API Key</DialogTitle>
                <DialogDescription>
                  Create a new API key for external access.
                </DialogDescription>
              </DialogHeader>
              
              {newKey ? (
                <div className="space-y-4 pt-4">
                  <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-md border border-destructive/20 mb-4">
                    Please copy this key now. You will not be able to see it again!
                  </div>
                  <div className="flex gap-2">
                    <Input readOnly value={newKey} className="font-mono bg-background/50" />
                    <Button variant="outline" size="icon" onClick={copyToClipboard} className="shrink-0">
                      {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
                    </Button>
                  </div>
                  <DialogFooter className="mt-6">
                    <Button onClick={() => setIsCreateOpen(false)} className="w-full font-mono uppercase tracking-wider text-xs">
                      Done
                    </Button>
                  </DialogFooter>
                </div>
              ) : (
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-4">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="font-mono text-xs uppercase text-muted-foreground">Key Name</FormLabel>
                          <FormControl>
                            <Input placeholder="GitHub Actions Deploy Key" className="font-mono" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <DialogFooter className="mt-6">
                      <Button type="submit" disabled={createApiKey.isPending} className="font-mono uppercase tracking-wider text-xs">
                        {createApiKey.isPending ? "Generating..." : "Generate"}
                      </Button>
                    </DialogFooter>
                  </form>
                </Form>
              )}
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-8 text-center text-muted-foreground font-mono">Loading...</div>
          ) : !apiKeys || apiKeys.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-border/50 rounded-lg bg-background/50">
              <p className="text-muted-foreground text-sm font-mono">No API keys found.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="font-mono text-xs uppercase tracking-wider">Name</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wider">Prefix</TableHead>
                  <TableHead className="font-mono text-xs uppercase tracking-wider">Created</TableHead>
                  <TableHead className="text-right"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apiKeys.map((key) => (
                  <TableRow key={key.id} className="border-border/50">
                    <TableCell className="font-medium">{key.name}</TableCell>
                    <TableCell className="font-mono text-muted-foreground">{key.keyPrefix}••••••••</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {format(new Date(key.createdAt), "MMM d, yyyy")}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button 
                        variant="ghost" 
                        size="icon"
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        onClick={() => handleDelete(key.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </MainLayout>
  );
}
