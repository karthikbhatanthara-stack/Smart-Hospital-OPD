'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LockKeyhole } from 'lucide-react';

import Brand from '../../components/Brand';
import { homePathForRole, login } from '../../lib/auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;

/** Only allow internal redirects, never an absolute URL from `?next=`. */
function safeNextPath(value) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  return value;
}

const POINTS = [
  'Live token queue for every doctor',
  'Emergency patients prioritised automatically',
  'Waiting times and daily analytics for staff'
];

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [nextPath, setNextPath] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(safeNextPath(params.get('next')));
  }, []);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setServerError('');
  }

  function validate() {
    const errors = {};
    if (!form.email.trim()) errors.email = 'Email is required.';
    else if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (!form.password) errors.password = 'Password is required.';
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setServerError('');

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await login({
        email: form.email.trim(),
        password: form.password
      });
      router.replace(nextPath || homePathForRole(user.role));
    } catch (error) {
      if (error.details) setFieldErrors(error.details);
      setServerError(error.message);
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Brand tone="light" />

        <div>
          <h2>One screen for the whole OPD day.</h2>
          <ul className="auth-points">
            {POINTS.map((point) => (
              <li key={point}>
                <CheckCircle2 aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <Link
            href="/"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.8rem',
              fontWeight: 600,
              marginBottom: 18
            }}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Back to home
          </Link>

          <h1>Welcome back</h1>
          <p className="auth-card__lead">
            Patients and hospital staff use the same login. You are taken to the right dashboard
            automatically.
          </p>

          {serverError ? (
            <p className="alert alert--error" role="alert">
              {serverError}
            </p>
          ) : null}

          <form className="form" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label className="form-label" htmlFor="email">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                className={`input${fieldErrors.email ? ' input--invalid' : ''}`}
                value={form.email}
                onChange={handleChange}
                autoComplete="email"
                placeholder="you@example.com"
                aria-invalid={fieldErrors.email ? 'true' : 'false'}
                aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                disabled={submitting}
                required
              />
              {fieldErrors.email ? (
                <span className="form-error" id="email-error">
                  {fieldErrors.email}
                </span>
              ) : null}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="password">
                Password
              </label>
              <div className="password-wrap">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className={`input${fieldErrors.password ? ' input--invalid' : ''}`}
                  value={form.password}
                  onChange={handleChange}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  aria-invalid={fieldErrors.password ? 'true' : 'false'}
                  aria-describedby={fieldErrors.password ? 'password-error' : undefined}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {fieldErrors.password ? (
                <span className="form-error" id="password-error">
                  {fieldErrors.password}
                </span>
              ) : null}
            </div>

            <button type="submit" className="btn btn--primary btn--block" disabled={submitting}>
              <LockKeyhole aria-hidden="true" />
              {submitting ? 'Signing in…' : 'Log in'}
            </button>
          </form>

          <p className="auth-switch">
            New patient? <Link href="/register">Create an account</Link>
          </p>

          <div className="auth-demo">
            <strong>Demo accounts</strong>
            <span>Admin: admin@smarthospital.test / Admin@123</span>
            <span>Patient: aarav@example.com / Patient@123</span>
          </div>
        </div>
      </main>
    </div>
  );
}
