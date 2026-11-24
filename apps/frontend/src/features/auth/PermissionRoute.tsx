import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type { Permission } from '@zenith/shared';
import { isAdminSubRoute } from '@/app/navigation';
import { RouteFallback } from '@/app/RouteFallback';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';

export function PermissionRoute({
  anyOf,
  allOf,
  children,
}: {
  anyOf?: readonly Permission[];
  allOf?: readonly Permission[];
  children: ReactNode;
}) {
  const { user, loading, hasPermission, hasAnyPermission, hasAdminAccess } = useAuth();
  const location = useLocation();

  if (loading) return <RouteFallback label="Checking session" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!user.isWhitelisted) return <Navigate to="/access-denied" replace />;

  const allowed = allOf
    ? allOf.every((permission) => hasPermission(permission))
    : anyOf
      ? hasAnyPermission(anyOf)
      : hasAdminAccess;

  if (!allowed) return <Navigate to="/my-profile" replace />;

  if (!isAdminSubRoute(location.pathname)) {
    return <>{children}</>;
  }

  return (
    <>
      <nav aria-label="Admin navigation" className="mb-4">
        <Button asChild variant="outline" size="sm" className="min-h-10 gap-1.5 rounded-lg text-xs">
          <Link to="/admin">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to Admin Hub</span>
          </Link>
        </Button>
      </nav>
      {children}
    </>
  );
}
