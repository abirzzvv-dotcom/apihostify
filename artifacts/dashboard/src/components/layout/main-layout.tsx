import { Sidebar } from "./sidebar";

export function MainLayout({ children, title, description }: { children: React.ReactNode, title?: string, description?: string }) {
  return (
    <div className="flex min-h-[100dvh] bg-background text-foreground font-sans">
      <Sidebar />
      <main className="flex-1 flex flex-col h-[100dvh] overflow-hidden">
        {(title || description) && (
          <header className="px-8 py-6 border-b border-border/50 bg-card/30 backdrop-blur-sm shrink-0 flex items-center justify-between pl-16 md:pl-8">
            <div>
              {title && <h1 className="text-2xl font-bold tracking-tight text-foreground font-mono">{title}</h1>}
              {description && <p className="text-sm text-muted-foreground mt-1">{description}</p>}
            </div>
          </header>
        )}
        <div className="flex-1 overflow-auto p-4 md:p-8">
          <div className="max-w-6xl mx-auto w-full">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
