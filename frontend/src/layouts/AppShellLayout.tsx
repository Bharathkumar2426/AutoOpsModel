import React, { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  CheckSquare,
  ChevronRight,
  Cpu,
  FileSearch,
  FolderGit2,
  GitBranch,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dropdown } from '@/components/ui/Dropdown';
import { cn } from '@/utils/cn';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects', label: 'Projects', icon: FolderGit2 },
  { to: '/workspaces', label: 'Workspaces', icon: GitBranch },
  { to: '/tasks', label: 'Tasks', icon: ListChecks },
  { to: '/investigations', label: 'Investigations', icon: Activity },
  { to: '/reports', label: 'Reports', icon: FileSearch },
  { to: '/approvals', label: 'Approvals', icon: CheckSquare },
  { to: '/evaluations', label: 'Evaluations', icon: BarChart3 },
  { to: '/audit', label: 'Audit Trail', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Platform Dashboard',
  '/projects': 'Projects',
  '/workspaces': 'Workspaces',
  '/tasks': 'Engineering Tasks',
  '/investigations': 'Investigations',
  '/reports': 'Investigation Reports',
  '/approvals': 'Approval Center',
  '/evaluations': 'AI & Agent Evaluations',
  '/audit': 'Audit Trail',
  '/settings': 'Settings',
};

export function AppShellLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const pageTitle =
    ROUTE_TITLES[location.pathname] ??
    (location.pathname.startsWith('/investigations/')
      ? 'Investigation Run Details'
      : location.pathname.startsWith('/reports/')
        ? 'Investigation Report'
        : location.pathname.startsWith('/approvals/')
          ? 'Approval Details'
          : location.pathname.startsWith('/evaluations/')
            ? 'Evaluation Report'
            : location.pathname.startsWith('/projects/')
            ? 'Project Workspace'
            : location.pathname.startsWith('/tasks/')
              ? 'Engineering Task'
              : 'AutoOps AI');

  const breadcrumbs = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    return segments.map((seg, idx) => ({
      label: seg.charAt(0).toUpperCase() + seg.slice(1),
      to: `/${segments.slice(0, idx + 1).join('/')}`,
      isLast: idx === segments.length - 1,
    }));
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Primary navigation" className="space-y-1 px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary/15 text-primary'
                  : 'text-foreground-muted hover:bg-surface-muted hover:text-foreground',
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar (Pinned) */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Cpu className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight">AutoOps AI</span>
          <Badge variant="outline" className="ml-auto text-[10px]">
            v1
          </Badge>
        </div>
        <div className="flex-1 overflow-y-auto">{renderNavLinks()}</div>
        <div className="border-t border-border p-4 text-xs text-foreground-muted">
          Intelligent Engineering Platform
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-border bg-surface">
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">AutoOps AI</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-foreground-muted hover:bg-surface-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNavLinks(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-surface px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-foreground-muted hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-sm font-semibold sm:text-base">{pageTitle}</h1>
              <nav aria-label="Breadcrumb" className="hidden items-center gap-1 text-xs text-foreground-muted sm:flex">
                <Link to="/dashboard" className="hover:text-foreground">
                  AutoOps
                </Link>
                {breadcrumbs.map((bc) => (
                  <React.Fragment key={bc.to}>
                    <ChevronRight className="h-3 w-3" />
                    {bc.isLast ? (
                      <span className="text-foreground">{bc.label}</span>
                    ) : (
                      <Link to={bc.to} className="hover:text-foreground">
                        {bc.label}
                      </Link>
                    )}
                  </React.Fragment>
                ))}
              </nav>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <Dropdown
              trigger={
                <Button variant="secondary" size="sm" className="gap-2">
                  <UserIcon className="h-3.5 w-3.5" />
                  <span className="hidden max-w-[140px] truncate sm:inline">
                    {user?.display_name ?? 'Account'}
                  </span>
                  {user?.role && (
                    <Badge variant="primary" className="hidden text-[10px] md:inline-flex">
                      {user.role}
                    </Badge>
                  )}
                </Button>
              }
              items={[
                {
                  label: 'Settings',
                  icon: <Settings className="h-3.5 w-3.5" />,
                  onSelect: () => navigate('/settings'),
                },
                {
                  label: 'Sign out',
                  icon: <LogOut className="h-3.5 w-3.5" />,
                  danger: true,
                  onSelect: () => {
                    void handleLogout();
                  },
                },
              ]}
            />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
