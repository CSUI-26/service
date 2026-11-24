import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ArrowRight, Loader2, Shield, Terminal } from 'lucide-react';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/useAuth';
import type { AuthUser } from '@/features/auth/types';
import { ApiError, api } from '@/lib/api';

interface DevAccountOption {
  npm: string;
  name: string;
  email: string;
  major: string;
  isSuperAdmin: boolean;
  roles: Array<{ id: string; slug: string; name: string }>;
  permissionCount: number;
}

export default function LoginPage() {
  const { user, loading, login, setSessionUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [redirecting, setRedirecting] = useState(false);
  const [devAccounts, setDevAccounts] = useState<DevAccountOption[] | null>(null);
  const [devLoggingInNpm, setDevLoggingInNpm] = useState<string | null>(null);
  const [devError, setDevError] = useState<string | null>(null);
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  useEffect(() => {
    if (!loading && user) navigate(from, { replace: true });
  }, [loading, user, navigate, from]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let active = true;
    api<{ data: DevAccountOption[] }>('/auth/dev-accounts')
      .then((res) => {
        if (active) setDevAccounts(res.data);
      })
      .catch(() => {
        if (active) setDevAccounts(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogin = () => {
    setRedirecting(true);
    login();
  };

  const handleDevLogin = async (npm: string) => {
    setDevLoggingInNpm(npm);
    setDevError(null);
    try {
      const res = await api<{ data: { success: boolean; redirect: string; user: AuthUser } }>(
        '/auth/dev-login',
        {
          method: 'POST',
          body: JSON.stringify({ npm }),
        },
      );
      setSessionUser(res.data.user);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        const body = err.body as { data?: { user?: AuthUser } } | undefined;
        setSessionUser(body?.data?.user ?? null);
        navigate('/access-denied', { replace: true });
        return;
      }
      setDevError(err instanceof Error ? err.message : 'Dev login failed');
    } finally {
      setDevLoggingInNpm(null);
    }
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center gap-4 overflow-hidden p-4">
      <div className="zenith-aura" aria-hidden="true" />
      <div className="zenith-auth-grid pointer-events-none fixed inset-0 -z-10 opacity-45" aria-hidden="true" />
      <div
        className="zenith-orb-cobalt pointer-events-none fixed -top-32 -right-24 -z-10 size-[28rem] rounded-full blur-3xl"
        aria-hidden="true"
      />
      <div
        className="zenith-orb-crimson pointer-events-none fixed -bottom-32 -left-24 -z-10 size-[26rem] rounded-full blur-3xl"
        aria-hidden="true"
      />

      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <Card className="surface-card zenith-fade-up w-full max-w-sm shadow-2xl">
        <CardHeader className="space-y-2 pb-4">
          <p className="zenith-fade-up zenith-stagger-1 font-mono text-[11px] font-medium uppercase tracking-[0.22em] text-muted-foreground">
            CSUI · Studio
          </p>
          <CardTitle className="zenith-fade-up zenith-stagger-2">
            <span className="zenith-wordmark zenith-wordmark-animated inline-block pr-1 text-3xl tracking-tight">
              ZENITH
            </span>
          </CardTitle>
          <CardDescription className="zenith-fade-up zenith-stagger-3 text-sm leading-relaxed">
            Sign in with your SSO-UI account to manage your Zenith profile, showcase your work, and explore the community.
          </CardDescription>
        </CardHeader>

        <CardContent className="zenith-fade-up zenith-stagger-4 space-y-3 pt-1">
          <Button
            type="button"
            size="lg"
            className="zenith-btn-shimmer group h-11 w-full cursor-pointer font-semibold"
            disabled={redirecting || devLoggingInNpm !== null}
            onClick={handleLogin}
          >
            {redirecting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Redirecting to SSO-UI...</span>
              </>
            ) : (
              <>
                <span>Sign in with SSO-UI</span>
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </>
            )}
          </Button>
          <p className="text-xs text-muted-foreground">
            Only registered Zenith accounts can access this panel.
          </p>
        </CardContent>
      </Card>

      {import.meta.env.DEV && devAccounts ? (
        <Card className="surface-card w-full max-w-sm border-dashed">
          <CardHeader className="space-y-1 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Terminal className="size-3.5" aria-hidden="true" />
                <span>Dev Quick Login</span>
              </div>
              <Badge variant="outline" className="font-mono text-[10px]">
                NODE_ENV=development
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Local persona switcher when ENABLE_DEV_AUTH=true.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 pt-0">
            {devError ? (
              <p className="text-xs text-destructive" role="alert">
                {devError}
              </p>
            ) : null}
            {devAccounts.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No seeded members found. Run pnpm seed:dev first.
              </p>
            ) : (
              <div className="space-y-1.5">
                {devAccounts.map((acc) => (
                  <Button
                    key={acc.npm}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto w-full justify-between px-3 py-2 text-left"
                    disabled={devLoggingInNpm !== null}
                    onClick={() => handleDevLogin(acc.npm)}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-foreground">
                          {acc.name}
                        </span>
                        {acc.isSuperAdmin ? (
                          <Badge variant="secondary" className="gap-1 text-[10px]">
                            <Shield className="size-2.5" aria-hidden="true" />
                            Super Admin
                          </Badge>
                        ) : acc.roles.length > 0 ? (
                          <Badge variant="outline" className="text-[10px]">
                            {acc.roles.map((r) => r.name).join(', ')}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                            {acc.permissionCount} perms
                          </Badge>
                        )}
                      </div>
                      <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {acc.npm}
                      </p>
                    </div>
                    {devLoggingInNpm === acc.npm ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                  </Button>
                ))}
              </div>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-between text-xs text-muted-foreground"
              disabled={devLoggingInNpm !== null}
              onClick={() => handleDevLogin('0000000000')}
            >
              <span>Test unregistered NPM (403 Access Denied)</span>
              <span className="font-mono tabular-nums">0000000000</span>
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
