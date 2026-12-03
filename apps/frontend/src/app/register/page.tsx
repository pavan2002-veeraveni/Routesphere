'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/providers/AuthProvider';
import { Button } from '@/components/ui/Primitives';

const registerSchema = z.object({
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  email: z.string().email('Valid email required'),
  phone: z.string().optional(),
  password: z.string().min(8, 'Minimum 8 characters'),
});

type RegisterForm = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const { register: registerUser } = useAuth();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({ resolver: zodResolver(registerSchema) });

  const onSubmit = async (data: RegisterForm) => {
    setErrorMsg(null);
    try {
      await registerUser(data);
      router.push('/');
    } catch (err: unknown) {
      setErrorMsg(
        (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ||
          'Registration failed'
      );
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <h1 className="text-xl font-bold text-slate-900">Create RouteSphere Account</h1>
        <p className="mt-1 text-xs text-slate-500">Customer self-service portal registration</p>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          {errorMsg ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{errorMsg}</div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">First Name</label>
              <input {...register('firstName')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              {errors.firstName ? <p className="mt-1 text-xs text-red-600">{errors.firstName.message}</p> : null}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Last Name</label>
              <input {...register('lastName')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              {errors.lastName ? <p className="mt-1 text-xs text-red-600">{errors.lastName.message}</p> : null}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Email</label>
            <input type="email" {...register('email')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            {errors.email ? <p className="mt-1 text-xs text-red-600">{errors.email.message}</p> : null}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Phone (Optional)</label>
            <input {...register('phone')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Password</label>
            <input type="password" {...register('password')} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            {errors.password ? <p className="mt-1 text-xs text-red-600">{errors.password.message}</p> : null}
          </div>

          <Button type="submit" disabled={isSubmitting} className="w-full py-2.5">
            {isSubmitting ? 'Creating account...' : 'Create Account'}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Already registered?{' '}
          <Link href="/login" className="font-semibold text-blue-600 hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
