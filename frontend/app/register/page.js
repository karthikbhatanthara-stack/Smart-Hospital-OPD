'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, UserPlus } from 'lucide-react';

import Brand from '../../components/Brand';
import { register } from '../../lib/auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: ''
};

const POINTS = [
  'Choose a doctor and an available slot',
  'Get a queue token for the day',
  'See your live position and estimated wait'
];

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setServerError('');
  }

  function validate() {
    const errors = {};

    if (!form.name.trim()) errors.name = 'Full name is required.';
    else if (form.name.trim().length < 2) errors.name = 'Name must be at least 2 characters.';

    if (!form.email.trim()) errors.email = 'Email is required.';
    else if (!EMAIL_PATTERN.test(form.email.trim())) errors.email = 'Enter a valid email address.';

    const phone = form.phone.trim().replace(/[\s()-]/g, '');
    if (!phone) errors.phone = 'Phone number is required.';
    else if (!PHONE_PATTERN.test(phone)) errors.phone = 'Enter a valid phone number.';

    if (!form.password) errors.password = 'Password is required.';
    else if (form.password.length < 8) errors.password = 'Use at least 8 characters.';
    else if (!/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      errors.password = 'Include at least one letter and one number.';
    }

    if (!form.confirmPassword) errors.confirmPassword = 'Please confirm your password.';
    else if (form.confirmPassword !== form.password) errors.confirmPassword = 'Passwords do not match.';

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
      await register({
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password
      });
      router.replace('/patient');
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
          <h2>Book once, then follow your token.</h2>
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

          <h1>Create your account</h1>
          <p className="auth-card__lead">
            Registration is for patients. Hospital staff accounts are created by the hospital
            administrator.
          </p>

          {serverError ? (
            <p className="alert alert--error" role="alert">
              {serverError}
            </p>
          ) : null}

          <form className="form" onSubmit={handleSubmit} noValidate>
            <div className="form-field">
              <label className="form-label" htmlFor="name">
                Full name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                className={`input${fieldErrors.name ? ' input--invalid' : ''}`}
                value={form.name}
                onChange={handleChange}
                autoComplete="name"
                placeholder="Aarav Sharma"
                disabled={submitting}
                aria-invalid={fieldErrors.name ? 'true' : 'false'}
                aria-describedby={fieldErrors.name ? 'name-error' : undefined}
                required
              />
              {fieldErrors.name ? (
                <span className="form-error" id="name-error">
                  {fieldErrors.name}
                </span>
              ) : null}
            </div>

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
                disabled={submitting}
                aria-invalid={fieldErrors.email ? 'true' : 'false'}
                aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                required
              />
              {fieldErrors.email ? (
                <span className="form-error" id="email-error">
                  {fieldErrors.email}
                </span>
              ) : null}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="phone">
                Phone number
              </label>
              <input
                id="phone"
                name="phone"
                type="tel"
                className={`input${fieldErrors.phone ? ' input--invalid' : ''}`}
                value={form.phone}
                onChange={handleChange}
                autoComplete="tel"
                placeholder="9876543210"
                disabled={submitting}
                aria-invalid={fieldErrors.phone ? 'true' : 'false'}
                aria-describedby={fieldErrors.phone ? 'phone-error' : undefined}
                required
              />
              {fieldErrors.phone ? (
                <span className="form-error" id="phone-error">
                  {fieldErrors.phone}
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
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  disabled={submitting}
                  aria-invalid={fieldErrors.password ? 'true' : 'false'}
                  aria-describedby="password-hint password-error"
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
              <span className="form-hint" id="password-hint">
                At least 8 characters, with one letter and one number.
              </span>
              {fieldErrors.password ? (
                <span className="form-error" id="password-error">
                  {fieldErrors.password}
                </span>
              ) : null}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="confirmPassword">
                Confirm password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                className={`input${fieldErrors.confirmPassword ? ' input--invalid' : ''}`}
                value={form.confirmPassword}
                onChange={handleChange}
                autoComplete="new-password"
                placeholder="Repeat your password"
                disabled={submitting}
                aria-invalid={fieldErrors.confirmPassword ? 'true' : 'false'}
                aria-describedby={fieldErrors.confirmPassword ? 'confirm-error' : undefined}
                required
              />
              {fieldErrors.confirmPassword ? (
                <span className="form-error" id="confirm-error">
                  {fieldErrors.confirmPassword}
                </span>
              ) : null}
            </div>

            <button type="submit" className="btn btn--primary btn--block" disabled={submitting}>
              <UserPlus aria-hidden="true" />
              {submitting ? 'Creating account…' : 'Create account'}
            </button>
          </form>

          <p className="auth-switch">
            Already registered? <Link href="/login">Log in</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
