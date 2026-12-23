import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { AuthLayout } from '@/layouts/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { normalizeApiError } from '@/services/apiClient';

const registerSchema = z
  .object({
    display_name: z.string().trim().min(1, 'Display name is required.').max(255),
    email: z.string().trim().email('Please enter a valid email address.'),
    mobile_number: z
      .string()
      .trim()
      .min(7, 'Please enter a valid mobile number.')
      .max(20, 'Mobile number is too long.')
      .regex(/^[+\d\s()-]+$/, 'Mobile number can only contain digits, spaces, +, -, and ().'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters long.')
      .max(128, 'Password must not exceed 128 characters.')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter.')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter.')
      .regex(/\d/, 'Password must contain at least one digit.')
      .regex(/[^A-Za-z0-9\s]/, 'Password must contain at least one special character.'),
    confirm_password: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match.',
    path: ['confirm_password'],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      display_name: '',
      email: '',
      mobile_number: '',
      password: '',
      confirm_password: '',
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    setSuccessMessage(null);
    try {
      await registerAccount({
        display_name: values.display_name,
        email: values.email,
        mobile_number: values.mobile_number,
        password: values.password,
      });
      setSuccessMessage('Account created. Redirecting to sign in...');
      setTimeout(() => navigate('/login', { replace: true }), 800);
    } catch (err) {
      setServerError(normalizeApiError(err).message);
    }
  };

  return (
    <AuthLayout>
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Create an AutoOps account</CardTitle>
          <CardDescription>
            Register as a developer to collaborate on software engineering investigations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {serverError && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 p-3 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="mb-4 flex items-center gap-2 rounded-md border border-success/40 bg-success/10 p-3 text-xs text-success"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <Input
              label="Display Name"
              type="text"
              autoComplete="name"
              placeholder="Jane Doe"
              error={errors.display_name?.message}
              {...register('display_name')}
            />
            <Input
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="jane@company.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Mobile Number"
              type="tel"
              autoComplete="tel"
              placeholder="+91 9876543210"
              error={errors.mobile_number?.message}
              {...register('mobile_number')}
            />
            <div className="relative">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Min 10 chars, upper, lower, digit, symbol"
                helperText="Must include uppercase, lowercase, digit, and special character."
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
            <div className="relative">
              <Input
                label="Confirm Password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Retype your password"
                className="pr-10"
                error={errors.confirm_password?.message}
                {...register('confirm_password')}
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute right-2.5 top-[29px] text-foreground-muted hover:text-foreground"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Button type="submit" className="w-full" isLoading={isSubmitting}>
              Create account
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-foreground-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </AuthLayout>
  );
}
