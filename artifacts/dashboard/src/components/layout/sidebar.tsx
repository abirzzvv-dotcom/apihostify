import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  TerminalSquare,
  KeyRound,
  LogOut,
  Menu,
  FolderGit2,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useGetMe } from "@workspace/api-client-react";
import { removeToken } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { useIsMobile } from "@/hooks/use-mobile";

const navItems = [
  { icon: LayoutDashboard, label: "Overview", href: "/" },
  { icon: FolderGit2, label: "Projects", href: "/projects" },
  { icon: KeyRound, label: "API Keys", href: "/settings" },
];

export function Sidebar() {
  const [location, setLocation] = useLocation();
  const { data: user } = useGetMe();

  const handleLogout = () => {
    removeToken();
    setLocation("/login");
  };

  const NavContent = () => (
    <div className="flex h-full flex-col">
      {/* Logo */}
      <div className="flex items-center px-6 py-5 border-b border-border/50">
        <TerminalSquare className="h-6 w-6 text-primary mr-3 shrink-0" />
        <div>
          <span className="font-mono text-base font-bold tracking-tight text-primary">TermuxHost</span>
          <p className="text-[10px] font-mono text-muted-foreground leading-none mt-0.5">Android Cloud Platform</p>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
          return (
            <Link key={item.href} href={item.href}>
              <Button
                variant={isActive ? "secondary" : "ghost"}
                className={`w-full justify-start gap-3 font-mono text-sm ${
                  isActive
                    ? "bg-primary/15 text-primary border border-primary/30 hover:bg-primary/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/30"
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Button>
            </Link>
          );
        })}
      </div>

      {/* User section */}
      <div className="p-3 border-t border-border/50 space-y-1">
        {user && !user.emailVerified && user.email && (
          <Link href="/verify-email">
            <div className="mb-2 mx-1 px-3 py-2 rounded-md bg-yellow-500/10 border border-yellow-500/20 flex items-center gap-2 cursor-pointer hover:bg-yellow-500/15 transition-colors">
              <Mail className="h-3 w-3 text-yellow-400 shrink-0" />
              <span className="text-xs font-mono text-yellow-400">Verify your email</span>
            </div>
          </Link>
        )}
        {user?.isAdmin && (
          <div className="mx-1 px-3 py-1.5 rounded-md flex items-center gap-2">
            <ShieldCheck className="h-3 w-3 text-primary shrink-0" />
            <span className="text-xs font-mono text-primary">Admin</span>
          </div>
        )}
        <div className="px-4 py-2">
          <p className="text-sm font-medium font-mono">{user?.username ?? "—"}</p>
          <p className="text-xs text-muted-foreground font-mono truncate">{user?.email ?? "no email"}</p>
        </div>
        <Button
          variant="ghost"
          className="w-full justify-start text-muted-foreground hover:text-destructive hover:bg-destructive/10 font-mono text-sm"
          onClick={handleLogout}
        >
          <LogOut className="mr-3 h-4 w-4" />
          Logout
        </Button>
      </div>
    </div>
  );

  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Sheet>
        <SheetTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="fixed top-4 left-4 z-50 bg-background/80 backdrop-blur-sm border-border"
          >
            <Menu className="h-5 w-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-64 p-0 border-r-border bg-card">
          <NavContent />
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <div className="w-64 border-r border-border/50 bg-card h-[100dvh] flex flex-col shrink-0">
      <NavContent />
    </div>
  );
}
