import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Mail } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/services/apiClient';
import { authService } from '@/services/authService';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login, sessionExpired, clearSessionExpiredNotice } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot / Reset Password flow
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [retypePassword, setRetypePassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showRetypePwd, setShowRetypePwd] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const fromPath =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/dashboard';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearSessionExpiredNotice();
    try {
      await login(values);
      navigate(fromPath, { replace: true });
    } catch (err) {
      setServerError(normalizeApiError(err).message);
    }
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setResetNotice(null);
    if (!resetEmail.trim()) {
      setServerError('Please enter your registered email address.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await authService.forgotPassword(resetEmail.trim());
      setResetNotice(res.message);
      setMode('reset');
    } catch (err) {
      setServerError(normalizeApiError(err).message);
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    setResetNotice(null);
    if (!resetCode.trim()) {
      setServerError('Please enter the 6-digit verification code.');
      return;
    }
    if (newPassword !== retypePassword) {
      setServerError('Passwords do not match.');
      return;
    }
    setResetBusy(true);
    try {
      const res = await authService.resetPassword({
        email: resetEmail.trim(),
        code: resetCode.trim(),
        new_password: newPassword,
      });
      setResetNotice(res.message);
      setResetCode('');
      setNewPassword('');
      setRetypePassword('');
      setMode('login');
    } catch (err) {
      setServerError(normalizeApiError(err).message);
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <AuthLayout>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            {mode === 'login'
              ? 'Sign in to AutoOps AI'
              : mode === 'forgot'
                ? 'Forgot Password'
                : 'Reset Your Password'}
          </CardTitle>
          <CardDescription>
            {mode === 'login'
              ? 'Access your engineering projects, RAG investigations, and approval workflows.'
              : mode === 'forgot'
                ? 'Enter your email to receive a verification code from laura.nanoteam03@gmail.com.'
                : 'Enter the verification code sent to your email and set a new password.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sessionExpired && mode === 'login' && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Your session has expired. Please sign in again.</span>
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 p-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          {resetNotice && (
            <div
              role="status"
              className="mb-4 flex items-center gap-2 rounded-md border border-success/40 bg-success/10 p-3 text-xs text-success"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{resetNotice}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
              <Input
                label="Email"
                type="email"
                autoComplete="email"
                placeholder="engineer@company.com"
                error={errors.email?.message}
                {...register('email')}
              />
              <div className="space-y-1.5">
                <div className="relative">
                  <Input
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="pr-10"
                    error={errors.password?.message}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-[29px] text-foreground-muted hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setServerError(null);
                      setResetNotice(null);
                      setMode('forgot');
                    }}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>
              <Button type="submit" className="w-full" isLoading={isSubmitting}>
                Sign in
              </Button>
            </form>
          ) : mode === 'forgot' ? (
            <form onSubmit={handleSendCode} className="space-y-4">
              <Input
                label="Registered Email"
                type="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@example.com"
              />
              <Button type="submit" className="w-full" isLoading={resetBusy}>
                <Mail className="h-4 w-4" />
                Send Verification Code
              </Button>
              <button
                type="button"
                onClick={() => {
                  setServerError(null);
                  setMode('login');
                }}
                className="flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign in
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <Input
                label="Verification Code"
                type="text"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="Enter 6-digit code"
              />
              <div className="relative">
                <Input
                  label="New Password"
                  type={showNewPwd ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 10 chars, upper, lower, digit, symbol"
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowNewPwd((prev) => !prev)}
                  className="absolute right-2.5 top-[29px] text-foreground-muted hover:text-foreground"
                >
                  {showNewPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="relative">
                <Input
                  label="Retype New Password"
                  type={showRetypePwd ? 'text' : 'password'}
                  value={retypePassword}
                  onChange={(e) => setRetypePassword(e.target.value)}
                  placeholder="Retype new password"
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={showRetypePwd ? 'Hide retype password' : 'Show retype password'}
                  onClick={() => setShowRetypePwd((prev) => !prev)}
                  className="absolute right-2.5 top-[29px] text-foreground-muted hover:text-foreground"
                >
                  {showRetypePwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <Button type="submit" className="w-full" isLoading={resetBusy}>
                <KeyRound className="h-4 w-4" />
                Save New Password
              </Button>
              <button
                type="button"
                onClick={() => {
                  setServerError(null);
                  setMode('login');
                }}
                className="flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign in
              </button>
            </form>
          )}

          <p className="mt-4 text-center text-xs text-foreground-muted">
            New to AutoOps?{' '}
            <Link to="/register" className="font-medium text-primary hover:underline">
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthLayout>
  );
}
