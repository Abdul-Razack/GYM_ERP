'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, ArrowLeft, ArrowRight, Building2, CheckCircle2, MapPin, User } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ErrorState } from '@/components/shared/error-state';
import { AuthCardSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { apiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/error-messages';
import type { ApiSchemas } from '@/lib/api/types';
import { useSession } from '@/lib/auth/session-context';
import { cn } from '@/lib/utils';

type RegisterOnboardingPayload = ApiSchemas['RegisterOnboardingDto'];
type DevRegisterOnboardingPayload = ApiSchemas['DevRegisterOnboardingDto'];
type RegisterOnboardingResponse = ApiSchemas['RegisterOnboardingResponseDto'];

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST, +05:30)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST, +04:00)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, +08:00)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'America/New_York', label: 'America/New_York (ET)' },
  { value: 'UTC', label: 'UTC' },
] as const;

const CURRENCY_OPTIONS = [
  { value: 'INR', label: 'INR — Indian Rupee' },
  { value: 'USD', label: 'USD — US Dollar' },
  { value: 'AED', label: 'AED — UAE Dirham' },
  { value: 'SGD', label: 'SGD — Singapore Dollar' },
  { value: 'GBP', label: 'GBP — British Pound' },
  { value: 'EUR', label: 'EUR — Euro' },
] as const;

const WIZARD_STEPS = [
  { number: 1, title: 'About you', icon: User },
  { number: 2, title: 'About your gym', icon: Building2 },
  { number: 3, title: 'First branch', icon: MapPin },
  { number: 4, title: 'Confirm', icon: CheckCircle2 },
] as const;

function createOnboardingSchema(isDevMode: boolean) {
  return z
    .object({
      ownerName: z
        .string()
        .trim()
        .min(1, 'Please enter your full name.')
        .max(120, 'Name must be 120 characters or fewer.'),
      email: isDevMode
        ? z.string().trim().email('Please enter a valid email address.')
        : z.string().trim(),
      phone: z
        .string()
        .trim()
        .min(1, 'Please enter a phone number.')
        .regex(
          /^[+\d\s()-]{7,20}$/,
          'Please enter a valid phone number (7 to 20 digits).',
        ),
      gymName: z
        .string()
        .trim()
        .min(1, 'Please enter your gym name.')
        .max(120, 'Gym name must be 120 characters or fewer.'),
      address: z
        .string()
        .trim()
        .min(1, 'Please enter your gym street address.')
        .max(300, 'Address must be 300 characters or fewer.'),
      city: z
        .string()
        .trim()
        .min(1, 'Please enter the city.')
        .max(120, 'City must be 120 characters or fewer.'),
      timezone: z
        .string()
        .trim()
        .min(1, 'Please choose a timezone.')
        .max(80, 'Timezone must be 80 characters or fewer.'),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/, 'Please choose a 3-letter currency code.'),
      firstBranchName: z
        .string()
        .trim()
        .min(1, 'Please enter your first branch name.')
        .max(120, 'Branch name must be 120 characters or fewer.'),
      sameAsGymAddress: z.boolean(),
      firstBranchAddress: z
        .string()
        .trim()
        .max(300, 'Branch address must be 300 characters or fewer.'),
    })
    .superRefine((values, ctx) => {
      if (!values.sameAsGymAddress && !values.firstBranchAddress.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['firstBranchAddress'],
          message: 'Please enter the branch address or keep "Same as gym address" checked.',
        });
      }
    });
}

type OnboardingFormValues = z.infer<ReturnType<typeof createOnboardingSchema>>;

function formatCombinedAddress(address: string, city: string): string {
  const cleanAddress = address.trim();
  const cleanCity = city.trim();
  if (!cleanAddress) return cleanCity;
  if (!cleanCity || cleanAddress.toLowerCase().includes(cleanCity.toLowerCase())) {
    return cleanAddress;
  }
  return `${cleanAddress}, ${cleanCity}`;
}

export function OnboardingWizard() {
  const router = useRouter();
  const { showToast } = useToast();
  const {
    isAuthenticated,
    isLoading,
    isSuperAdmin,
    onboardingCandidate,
    signInWithGoogle,
    completeOnboardingSignIn,
  } = useSession();

  const isDevMode = process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';

  const [step, setStep] = useState<number>(1);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateAccountError, setDuplicateAccountError] = useState<string | null>(null);
  const [googleStartPending, setGoogleStartPending] = useState<boolean>(false);
  const finishingOnboardingRef = useRef<boolean>(false);
  const prefilledOwnerRef = useRef<boolean>(false);

  const schema = createOnboardingSchema(isDevMode);

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingFormValues>({
    resolver: zodResolver(schema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    shouldUnregister: false,
    defaultValues: {
      ownerName: '',
      email: '',
      phone: '',
      gymName: '',
      address: '',
      city: '',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      firstBranchName: 'Main branch',
      sameAsGymAddress: true,
      firstBranchAddress: '',
    },
  });

  useEffect(() => {
    if (prefilledOwnerRef.current || !onboardingCandidate) return;
    if (!getValues('ownerName').trim() && onboardingCandidate.name?.trim()) {
      setValue('ownerName', onboardingCandidate.name.trim(), { shouldDirty: false });
    }
    prefilledOwnerRef.current = true;
  }, [getValues, onboardingCandidate, setValue]);

  useEffect(() => {
    if (isLoading || finishingOnboardingRef.current) return;
    if (isAuthenticated) {
      router.replace(isSuperAdmin ? '/admin' : '/dashboard');
    }
  }, [isAuthenticated, isLoading, isSuperAdmin, router]);

  const values = watch();
  const formattedGymAddress = formatCombinedAddress(values.address, values.city);
  const displayEmail = isDevMode ? values.email : onboardingCandidate?.email ?? '';

  const handleGoogleContinue = async () => {
    setSubmitError(null);
    setGoogleStartPending(true);
    try {
      await signInWithGoogle('/onboarding');
    } catch (err) {
      setGoogleStartPending(false);
      setSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to start Google verification right now.',
      );
    }
  };

  const handleNext = async () => {
    setSubmitError(null);
    setDuplicateAccountError(null);

    if (step === 1) {
      const fields: Array<keyof OnboardingFormValues> = isDevMode
        ? ['ownerName', 'email', 'phone']
        : ['ownerName', 'phone'];
      const valid = await trigger(fields);
      if (valid) setStep(2);
      return;
    }

    if (step === 2) {
      const valid = await trigger(['gymName', 'address', 'city', 'timezone', 'currency']);
      if (valid) setStep(3);
      return;
    }

    if (step === 3) {
      const fields: Array<keyof OnboardingFormValues> = values.sameAsGymAddress
        ? ['firstBranchName']
        : ['firstBranchName', 'firstBranchAddress'];
      const valid = await trigger(fields);
      if (valid) setStep(4);
    }
  };

  const handleBack = () => {
    setSubmitError(null);
    setDuplicateAccountError(null);
    setStep((prev) => Math.max(1, prev - 1));
  };

  const onSubmit = async (formValues: OnboardingFormValues) => {
    if (step < 4) {
      await handleNext();
      return;
    }

    setSubmitError(null);
    setDuplicateAccountError(null);

    const commonPayload = {
      gymName: formValues.gymName.trim(),
      ownerName: formValues.ownerName.trim(),
      phone: formValues.phone.trim(),
      address: formValues.address.trim(),
      city: formValues.city.trim(),
      timezone: formValues.timezone.trim() || 'Asia/Kolkata',
      currency: formValues.currency.trim().toUpperCase() || 'INR',
      firstBranchName: formValues.firstBranchName.trim() || 'Main branch',
      ...(formValues.sameAsGymAddress
        ? {}
        : { firstBranchAddress: formValues.firstBranchAddress.trim() }),
    };

    try {
      finishingOnboardingRef.current = true;
      if (isDevMode) {
        const body: DevRegisterOnboardingPayload = {
          ...commonPayload,
          email: formValues.email.trim().toLowerCase(),
        };
        const created = await apiClient.post<RegisterOnboardingResponse>(
          '/api/v1/onboarding/dev-register',
          body,
          { skipTenantHeaders: true, skipUnauthorizedRedirect: true },
        );
        await completeOnboardingSignIn({ userId: created.userId });
      } else {
        if (!onboardingCandidate?.idToken) {
          finishingOnboardingRef.current = false;
          setSubmitError('Your Google verification expired. Please click Continue with Google again.');
          return;
        }
        const body: RegisterOnboardingPayload = {
          ...commonPayload,
          id_token: onboardingCandidate.idToken,
        };
        const created = await apiClient.post<RegisterOnboardingResponse>(
          '/api/v1/onboarding/register',
          body,
          { skipTenantHeaders: true, skipUnauthorizedRedirect: true },
        );
        await completeOnboardingSignIn({
          userId: created.userId,
          idToken: onboardingCandidate.idToken,
        });
      }

      showToast({
        variant: 'success',
        title: `Welcome! ${formValues.gymName.trim()} is ready.`,
      });
      router.replace('/dashboard');
    } catch (err) {
      finishingOnboardingRef.current = false;
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateAccountError(err.message);
        return;
      }
      if (err instanceof ApiError && err.status === 429) {
        setSubmitError('Too many registration attempts from this network. Please wait and try again.');
        return;
      }
      setSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to create your gym right now. Please try again.',
      );
    }
  };

  if (isLoading || (isAuthenticated && !finishingOnboardingRef.current)) {
    return <AuthCardSkeleton label="Checking your session..." />;
  }

  if (!isDevMode && !onboardingCandidate) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white">
                G
              </span>
              <div>
                <h1 className="text-xl font-bold text-slate-900">Register your gym</h1>
                <p className="text-xs text-slate-600">Step 0 — Verify your Google account</p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {submitError ? <ErrorState title="Verification failed" message={submitError} /> : null}
            <p className="text-sm text-slate-600">
              Continue with Google first so we can verify your email before setting up your gym
              workspace. No payment setup is required to start.
            </p>
            <Button
              type="button"
              className="w-full"
              size="lg"
              disabled={googleStartPending}
              onClick={() => void handleGoogleContinue()}
            >
              {googleStartPending ? 'Redirecting to Google...' : 'Continue with Google'}
            </Button>
            <div className="border-t border-slate-200 pt-3 text-center text-sm text-slate-600">
              Already have an account?{' '}
              <Link href="/login" className="font-medium text-teal-700 hover:underline">
                Sign in instead
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  const progressPercent = (step / WIZARD_STEPS.length) * 100;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-xl space-y-4">
        <Card>
          <CardHeader className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-sm font-bold text-white">
                  G
                </span>
                <div>
                  <h1 className="text-xl font-bold text-slate-900">Set up your gym</h1>
                  <p className="text-xs text-slate-600">
                    Start a free trial workspace — takes less than 2 minutes
                  </p>
                </div>
              </div>
              <Link href="/login" className="text-xs font-medium text-teal-700 hover:underline">
                Sign in instead
              </Link>
            </div>

            <nav aria-label="Registration progress" className="space-y-2">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-teal-700 transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <ol className="grid grid-cols-4 gap-2 text-xs">
                {WIZARD_STEPS.map((item) => {
                  const Icon = item.icon;
                  const isDone = step > item.number;
                  const isCurrent = step === item.number;
                  return (
                    <li
                      key={item.number}
                      aria-current={isCurrent ? 'step' : undefined}
                      className={cn(
                        'flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium transition-colors',
                        isCurrent
                          ? 'bg-teal-50 text-teal-800'
                          : isDone
                            ? 'text-emerald-700'
                            : 'text-slate-500',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]',
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : isCurrent
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-200 text-slate-600',
                        )}
                      >
                        {isDone ? <Check aria-hidden="true" className="h-3 w-3" /> : item.number}
                      </span>
                      <span className="hidden truncate sm:inline">{item.title}</span>
                      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 sm:hidden" />
                    </li>
                  );
                })}
              </ol>
            </nav>
          </CardHeader>

          <CardContent className="space-y-5">
            {duplicateAccountError ? (
              <div className="space-y-2.5">
                <ErrorState title="Account already exists" message={duplicateAccountError} />
                <Link
                  href="/login"
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
                >
                  Please sign in instead
                </Link>
              </div>
            ) : null}

            {submitError ? <ErrorState title="Could not create gym" message={submitError} /> : null}

            <form
              noValidate
              onSubmit={(event) => void handleSubmit(onSubmit)(event)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  step < 4 &&
                  (event.target as HTMLElement).tagName !== 'TEXTAREA'
                ) {
                  event.preventDefault();
                  void handleNext();
                }
              }}
              className="space-y-4"
            >
              {step === 1 ? (
                <section aria-labelledby="step-1-heading" className="space-y-4">
                  <div>
                    <h2 id="step-1-heading" className="text-base font-semibold text-slate-900">
                      Step 1: About you
                    </h2>
                    <p className="text-xs text-slate-600">
                      You will be set up as the owner of this gym workspace.
                    </p>
                  </div>

                  {!isDevMode && onboardingCandidate ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      Verified Google email:{' '}
                      <span className="font-semibold text-slate-900">
                        {onboardingCandidate.email}
                      </span>
                    </div>
                  ) : null}

                  <FormField
                    id="onboarding-owner-name"
                    label="Your full name"
                    required
                    error={errors.ownerName?.message}
                  >
                    {(a11yProps) => (
                      <Input
                        {...a11yProps}
                        autoFocus
                        placeholder="e.g. Rohan Sharma"
                        {...register('ownerName')}
                      />
                    )}
                  </FormField>

                  {isDevMode ? (
                    <FormField
                      id="onboarding-owner-email"
                      label="Work email"
                      required
                      hint="Use a new email not already registered."
                      error={errors.email?.message}
                    >
                      {(a11yProps) => (
                        <Input
                          {...a11yProps}
                          type="email"
                          placeholder="owner@yourgym.com"
                          {...register('email')}
                        />
                      )}
                    </FormField>
                  ) : null}

                  <FormField
                    id="onboarding-phone"
                    label="Phone number"
                    required
                    hint="Include country code if outside India, e.g. +919876543210"
                    error={errors.phone?.message}
                  >
                    {(a11yProps) => (
                      <Input
                        {...a11yProps}
                        type="tel"
                        placeholder="+919876543210"
                        {...register('phone')}
                      />
                    )}
                  </FormField>
                </section>
              ) : null}

              {step === 2 ? (
                <section aria-labelledby="step-2-heading" className="space-y-4">
                  <div>
                    <h2 id="step-2-heading" className="text-base font-semibold text-slate-900">
                      Step 2: About your gym
                    </h2>
                    <p className="text-xs text-slate-600">
                      These details appear on invoices, member records, and receipts.
                    </p>
                  </div>

                  <FormField
                    id="onboarding-gym-name"
                    label="Gym name"
                    required
                    error={errors.gymName?.message}
                  >
                    {(a11yProps) => (
                      <Input
                        {...a11yProps}
                        autoFocus
                        placeholder="e.g. Iron Temple Fitness"
                        {...register('gymName')}
                      />
                    )}
                  </FormField>

                  <FormField
                    id="onboarding-gym-address"
                    label="Street address"
                    required
                    error={errors.address?.message}
                  >
                    {(a11yProps) => (
                      <Textarea
                        {...a11yProps}
                        rows={2}
                        placeholder="42 Residency Road, Ashok Nagar"
                        {...register('address')}
                      />
                    )}
                  </FormField>

                  <FormField
                    id="onboarding-gym-city"
                    label="City"
                    required
                    error={errors.city?.message}
                  >
                    {(a11yProps) => (
                      <Input {...a11yProps} placeholder="Bengaluru" {...register('city')} />
                    )}
                  </FormField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      id="onboarding-timezone"
                      label="Timezone"
                      required
                      error={errors.timezone?.message}
                    >
                      {(a11yProps) => (
                        <Select {...a11yProps} {...register('timezone')}>
                          {TIMEZONE_OPTIONS.map((tz) => (
                            <option key={tz.value} value={tz.value}>
                              {tz.label}
                            </option>
                          ))}
                        </Select>
                      )}
                    </FormField>

                    <FormField
                      id="onboarding-currency"
                      label="Currency"
                      required
                      error={errors.currency?.message}
                    >
                      {(a11yProps) => (
                        <Select {...a11yProps} {...register('currency')}>
                          {CURRENCY_OPTIONS.map((curr) => (
                            <option key={curr.value} value={curr.value}>
                              {curr.label}
                            </option>
                          ))}
                        </Select>
                      )}
                    </FormField>
                  </div>
                </section>
              ) : null}

              {step === 3 ? (
                <section aria-labelledby="step-3-heading" className="space-y-4">
                  <div>
                    <h2 id="step-3-heading" className="text-base font-semibold text-slate-900">
                      Step 3: First branch
                    </h2>
                    <p className="text-xs text-slate-600">
                      Every gym starts with one active branch. You can add more later.
                    </p>
                  </div>

                  <FormField
                    id="onboarding-branch-name"
                    label="First branch name"
                    required
                    error={errors.firstBranchName?.message}
                  >
                    {(a11yProps) => (
                      <Input
                        {...a11yProps}
                        autoFocus
                        placeholder="Main branch"
                        {...register('firstBranchName')}
                      />
                    )}
                  </FormField>

                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-teal-700"
                      {...register('sameAsGymAddress')}
                    />
                    <span>Same as gym address</span>
                  </label>

                  {values.sameAsGymAddress ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
                      <p className="text-xs font-medium text-slate-500">Branch address</p>
                      <p className="mt-0.5">{formattedGymAddress || 'Matches your gym address'}</p>
                    </div>
                  ) : (
                    <FormField
                      id="onboarding-branch-address"
                      label="Branch address"
                      required
                      error={errors.firstBranchAddress?.message}
                    >
                      {(a11yProps) => (
                        <Textarea
                          {...a11yProps}
                          rows={2}
                          placeholder="Enter branch street address and city"
                          {...register('firstBranchAddress')}
                        />
                      )}
                    </FormField>
                  )}
                </section>
              ) : null}

              {step === 4 ? (
                <section aria-labelledby="step-4-heading" className="space-y-4">
                  <div>
                    <h2 id="step-4-heading" className="text-base font-semibold text-slate-900">
                      Confirm your setup
                    </h2>
                    <p className="text-xs text-slate-600">
                      Review your details before creating your trial workspace.
                    </p>
                  </div>

                  <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/70 text-sm">
                    <div className="flex items-start justify-between gap-4 px-4 py-3">
                      <dt className="text-slate-600">Owner</dt>
                      <dd className="text-right font-medium text-slate-900">
                        <div>{values.ownerName.trim()}</div>
                        <div className="text-xs font-normal text-slate-600">{displayEmail}</div>
                        <div className="text-xs font-normal text-slate-600">
                          {values.phone.trim()}
                        </div>
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-4 px-4 py-3">
                      <dt className="text-slate-600">Gym</dt>
                      <dd className="text-right font-medium text-slate-900">
                        <div>{values.gymName.trim()}</div>
                        <div className="text-xs font-normal text-slate-600">
                          {formattedGymAddress}
                        </div>
                        <div className="text-xs font-normal text-slate-600">
                          {values.timezone} · {values.currency.toUpperCase()}
                        </div>
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-4 px-4 py-3">
                      <dt className="text-slate-600">First branch</dt>
                      <dd className="text-right font-medium text-slate-900">
                        <div>{values.firstBranchName.trim() || 'Main branch'}</div>
                        <div className="text-xs font-normal text-slate-600">
                          {values.sameAsGymAddress
                            ? formattedGymAddress
                            : values.firstBranchAddress.trim()}
                        </div>
                      </dd>
                    </div>
                  </dl>
                </section>
              ) : null}

              <div className="flex items-center justify-between border-t border-slate-200 pt-4">
                {step > 1 ? (
                  <Button
                    key="wizard-back"
                    type="button"
                    variant="outline"
                    disabled={isSubmitting}
                    onClick={handleBack}
                  >
                    <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                    Back
                  </Button>
                ) : (
                  <span />
                )}

                {step < 4 ? (
                  <Button key="wizard-next" type="button" onClick={() => void handleNext()}>
                    Next
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button key="wizard-submit" type="submit" disabled={isSubmitting}>
                    {isSubmitting ? 'Creating your gym...' : 'Create my gym'}
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

