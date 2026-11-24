import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { RouteFallback } from '@/app/RouteFallback';
import { AppProviders } from '@/app/providers';
import { AppLayout } from '@/components/layout/AppLayout';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { PermissionRoute } from '@/features/auth/PermissionRoute';

import AccessDeniedPage from '@/features/auth/AccessDeniedPage';
const LoginPage = lazy(() => import('@/features/auth/LoginPage'));
const AuthCallbackPage = lazy(() => import('@/features/auth/AuthCallbackPage'));
const AdminHubPage = lazy(() => import('@/features/admin/AdminHubPage'));
const ProgramsPage = lazy(() => import('@/features/programs/ProgramsPage'));
const CoursesPage = lazy(() => import('@/features/courses/CoursesPage'));
const MembersPage = lazy(() => import('@/features/members/MembersPage'));
const AchievementsPage = lazy(() => import('@/features/achievements/AchievementsPage'));
const GalleryPage = lazy(() => import('@/features/gallery/GalleryPage'));
const ActivitiesPage = lazy(() => import('@/features/activities/ActivitiesPage'));
const AdminRequestsPage = lazy(() => import('@/features/requests/AdminRequestsPage'));
const RolesPage = lazy(() => import('@/features/roles/RolesPage'));
const ContentRequestsPage = lazy(() => import('@/features/content-requests/ContentRequestsPage'));
const FeedbackPage = lazy(() => import('@/features/feedback/FeedbackPage'));
const MyProfilePage = lazy(() => import('@/features/members/MyProfilePage'));
const EditProfilePage = lazy(() => import('@/features/members/EditProfilePage'));
const NotFoundPage = lazy(() => import('@/app/NotFoundPage'));

export function AppRoutes() {
  return (
    <AppProviders>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/access-denied" element={<AccessDeniedPage />} />
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/my-profile" replace />} />
            <Route path="admin" element={<PermissionRoute><AdminHubPage /></PermissionRoute>} />
            <Route
              path="programs"
              element={
                <PermissionRoute anyOf={['programs:create', 'programs:update', 'programs:delete']}>
                  <ProgramsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="courses"
              element={
                <PermissionRoute anyOf={['courses:create', 'courses:update', 'courses:delete']}>
                  <CoursesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="members"
              element={
                <PermissionRoute
                  anyOf={[
                    'members:create',
                    'members:update',
                    'members:delete',
                    'members:read_pii',
                    'members:assign_access',
                  ]}
                >
                  <MembersPage />
                </PermissionRoute>
              }
            />
            <Route
              path="achievements"
              element={
                <PermissionRoute anyOf={['achievements:create', 'achievements:update', 'achievements:delete']}>
                  <AchievementsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="gallery"
              element={
                <PermissionRoute anyOf={['gallery:create', 'gallery:update', 'gallery:delete']}>
                  <GalleryPage />
                </PermissionRoute>
              }
            />
            <Route
              path="activities"
              element={
                <PermissionRoute anyOf={['activities:create', 'activities:update', 'activities:delete']}>
                  <ActivitiesPage />
                </PermissionRoute>
              }
            />
            <Route
              path="admin/requests"
              element={
                <PermissionRoute
                  anyOf={[
                    'content_requests:read_all',
                    'content_requests:manage',
                    'feedback:read_all',
                    'feedback:manage',
                  ]}
                >
                  <AdminRequestsPage />
                </PermissionRoute>
              }
            />
            <Route
              path="admin/roles"
              element={
                <PermissionRoute anyOf={['roles:read']}>
                  <RolesPage />
                </PermissionRoute>
              }
            />
            <Route path="my-profile" element={<MyProfilePage />} />
            <Route path="my-profile/edit" element={<EditProfilePage />} />
            <Route path="content-requests" element={<ContentRequestsPage />} />
            <Route path="feedback" element={<FeedbackPage />} />
            <Route path="directory" element={<Navigate to="/my-profile" replace />} />
            <Route path="requests" element={<Navigate to="/content-requests" replace />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </AppProviders>
  );
}
