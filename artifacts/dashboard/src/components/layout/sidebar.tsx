import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { 
  LayoutDashboard, 
  TerminalSquare, 
  KeyRound, 
  LogOut,
  Menu
} from "lucide-react";
import { useGetMe } from "@workspace/api-client-react";
import { removeToken } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";

const navItems = [
  { icon: LayoutDashboard, label: "Overview", href: "/" },
  { icon: TerminalSquare, label: "Projects", href: "/projects" },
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
      <div className="flex items-center px-6 py-6 border-b border-border/50">
        <TerminalSquare className="h-6 w-6 text-primary mr-3" />
        <span className="font-mono text-lg font-bold tracking-tight text-primary">TermuxHost</span>
      </div>

      <div className="flex-1 px-4 py-6 space-y-2 overflow-y-auto">
        {navItems.map((item) => {
          const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
          return (
            <Link key={item.href} href={item.href}>
              <Button
                variant={isActive ? "secondary" : "ghost"}
                className={`w-full justify-start ${isActive ? "bg-secondary/50 font-medium" : "text-muted-foreground hover:text-foreground"}`}
              >
                <item.icon className="mr-3 h-4 w-4" />
                {item.label}
              </Button>
            </Link>
          );
        })}
      </div>

      <div className="p-4 border-t border-border/50 bg-background/50">
        <div className="mb-4 px-4">
          <p className="text-sm font-medium">{user?.username}</p>
          <p className="text-xs text-muted-foreground font-mono truncate">{user?.id}</p>
        </div>
        <Button variant="ghost" className="w-full justify-start text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={handleLogout}>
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
          <Button variant="outline" size="icon" className="fixed top-4 left-4 z-50 bg-background/80 backdrop-blur-sm border-border">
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
    <div className="w-64 border-r border-border/50 bg-card h-[100dvh] flex flex-col">
      <NavContent />
    </div>
  );
}
