import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";
import { getToken } from "@/lib/auth";

import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import Login from "@/pages/login";
import Projects from "@/pages/projects/index";
import ProjectDetail from "@/pages/projects/[id]";
import ProjectTerminal from "@/pages/projects/terminal";
import ProjectDeployments from "@/pages/projects/deployments";
import Settings from "@/pages/settings";
import VerifyEmail from "@/pages/verify-email";
import ForgotPassword from "@/pages/forgot-password";
import ResetPassword from "@/pages/reset-password";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

setBaseUrl(import.meta.env.VITE_API_URL || "");
setAuthTokenGetter(() => getToken());

function AuthGuard({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const token = getToken();

  useEffect(() => {
    if (!token && location !== "/login" && location !== "/forgot-password" && location !== "/reset-password" && location !== "/verify-email") {
      setLocation("/login");
    }
  }, [token, location, setLocation]);

  if (!token && location !== "/login" && location !== "/forgot-password" && location !== "/reset-password" && location !== "/verify-email") {
    return null;
  }

  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/verify-email" component={VerifyEmail} />
      <Route path="/">
        <AuthGuard>
          <Dashboard />
        </AuthGuard>
      </Route>
      <Route path="/projects">
        <AuthGuard>
          <Projects />
        </AuthGuard>
      </Route>
      <Route path="/projects/:id/terminal">
        <AuthGuard>
          <ProjectTerminal />
        </AuthGuard>
      </Route>
      <Route path="/projects/:id/deployments">
        <AuthGuard>
          <ProjectDeployments />
        </AuthGuard>
      </Route>
      <Route path="/projects/:id">
        <AuthGuard>
          <ProjectDetail />
        </AuthGuard>
      </Route>
      <Route path="/settings">
        <AuthGuard>
          <Settings />
        </AuthGuard>
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL?.replace(/\/$/, "") || ""}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
