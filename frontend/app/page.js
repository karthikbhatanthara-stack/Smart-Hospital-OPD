import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  BellRing,
  CalendarCheck,
  Check,
  HeartPulse,
  Radio,
  ShieldCheck,
  Stethoscope,
  Ticket,
  UserRound,
  Users
} from 'lucide-react';

import Brand from '../components/Brand';
import Reveal from '../components/Reveal';

const FEATURES = [
  {
    icon: CalendarCheck,
    title: 'Book in under a minute',
    text: 'Pick a doctor, a date and an open slot. The token is issued instantly and saved to your account.'
  },
  {
    icon: Radio,
    title: 'A queue that updates itself',
    text: 'Your position and estimated wait refresh live as the doctor calls patients — no refreshing, no guessing.'
  },
  {
    icon: ShieldCheck,
    title: 'Emergency-first, always',
    text: 'Staff can flag an urgent case and the queue re-orders for everyone at once, in the open.'
  },
  {
    icon: BellRing,
    title: 'A nudge before your turn',
    text: 'When you are a few places away, a notification lands in your inbox so you can head to the right room.'
  },
  {
    icon: Stethoscope,
    title: 'Doctor-wise clarity',
    text: 'Sessions, capacity and per-doctor load are visible to staff, so the day is planned instead of improvised.'
  },
  {
    icon: BarChart3,
    title: 'Numbers you can act on',
    text: 'Waiting, completed, no-shows, average wait and utilisation for any date, straight from the live database.'
  }
];

export default function HomePage() {
  return (
    <>
      <header className="site-header">
        <div className="container site-header__inner">
          <Brand />
          <nav className="site-nav" aria-label="Main navigation">
            <Link href="/login" className="btn btn--ghost">
              Log in
            </Link>
            <Link href="/register" className="btn btn--primary">
              Register
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero">
          <span className="hero__glow hero__glow--a" aria-hidden="true" />
          <span className="hero__glow hero__glow--b" aria-hidden="true" />
          <div className="container hero__inner">
            <div>
              <span className="hero__eyebrow">
                <HeartPulse size={14} aria-hidden="true" />
                Outpatient Department
              </span>
              <h1>
                Shorter waits, <em>calmer OPDs.</em>
              </h1>
              <p className="hero__lead">
                Book an appointment, receive a queue token and follow your live position from
                your phone. Hospital staff get one screen for the whole day&apos;s queue,
                including emergency priority.
              </p>
              <div className="hero__actions">
                <Link href="/register" className="btn btn--primary">
                  Book an appointment
                  <ArrowRight aria-hidden="true" />
                </Link>
                <Link href="/login" className="btn btn--secondary">
                  Hospital staff login
                </Link>
              </div>
              <p className="hero__note">
                <Check size={15} aria-hidden="true" />
                No app install. Works on any phone browser.
              </p>

              <div className="hero__trust">
                <span>
                  <ShieldCheck aria-hidden="true" />
                  Private by role
                </span>
                <span>
                  <Users aria-hidden="true" />
                  Patient &amp; staff views
                </span>
                <span>
                  <Radio aria-hidden="true" />
                  Updates in real time
                </span>
              </div>
            </div>

            <div className="token-preview" aria-hidden="true">
              <div className="token-preview__head">
                <div>
                  <div className="token-preview__label">Your token</div>
                  <div className="token-preview__doctor">Dr. Meera Krishnan</div>
                </div>
                <div className="token-preview__token">A-14</div>
              </div>
              <div className="token-preview__rows">
                <div className="token-preview__row">
                  <span>Queue position</span>
                  <strong>3rd in line</strong>
                </div>
                <div className="token-preview__row">
                  <span>Estimated wait</span>
                  <strong>20 minutes</strong>
                </div>
                <div className="token-preview__row">
                  <span>Status</span>
                  <span className="badge badge--waiting">Waiting</span>
                </div>
              </div>
              <div className="token-preview__foot">
                <span className="badge badge--live">Live</span>
                Updates automatically as the doctor calls patients.
              </div>
            </div>
          </div>
        </section>

        <section className="section" aria-labelledby="how-it-works">
          <div className="container">
            <Reveal className="section__head">
              <h2 id="how-it-works">Three steps, one calm visit</h2>
              <p>
                Every position shown to a patient is calculated from the live hospital queue,
                never from a placeholder.
              </p>
            </Reveal>

            <div className="steps">
              <Reveal as="article" className="step" delay={0}>
                <span className="step__index">1</span>
                <h3>Book a slot</h3>
                <p>
                  Choose a doctor, department, date and an available time slot from the
                  doctor&apos;s published schedule.
                </p>
              </Reveal>
              <Reveal as="article" className="step" delay={110}>
                <span className="step__index">2</span>
                <h3>Get your token</h3>
                <p>
                  Your appointment joins that doctor&apos;s queue for the day and a unique token
                  number is issued automatically.
                </p>
              </Reveal>
              <Reveal as="article" className="step" delay={220}>
                <span className="step__index">3</span>
                <h3>Follow the queue</h3>
                <p>
                  Watch your position and estimated wait in real time, and get a notification
                  when your turn is close.
                </p>
              </Reveal>
            </div>
          </div>
        </section>

        <section className="section section--tinted" aria-labelledby="features">
          <div className="container">
            <Reveal className="section__head">
              <h2 id="features">Designed around the waiting room</h2>
              <p>
                Less crowd, fewer repeated questions, and a queue everyone can see at the same
                time.
              </p>
            </Reveal>

            <div className="feature-grid">
              {FEATURES.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <Reveal
                    key={feature.title}
                    className="feature-card"
                    delay={(index % 3) * 90}
                  >
                    <span className="feature-icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section className="section" aria-labelledby="roles">
          <div className="container">
            <Reveal className="section__head">
              <h2 id="roles">Two roles, one shared queue</h2>
              <p>Patients see their own visit. Staff see the whole day.</p>
            </Reveal>

            <div className="info-grid">
              <Reveal className="info-grid__item" delay={0}>
                <h3>
                  <UserRound aria-hidden="true" />
                  For patients
                </h3>
                <p>
                  Upcoming visits, appointment history and cancellations in one place, with
                  emergency changes reflected immediately.
                </p>
              </Reveal>
              <Reveal className="info-grid__item" delay={90}>
                <h3>
                  <Ticket aria-hidden="true" />
                  For the front desk
                </h3>
                <p>
                  Call the next patient, mark emergencies, complete or skip consultations and
                  keep every screen in sync.
                </p>
              </Reveal>
              <Reveal className="info-grid__item" delay={180}>
                <h3>
                  <ShieldCheck aria-hidden="true" />
                  Emergency priority
                </h3>
                <p>
                  A flagged patient moves ahead of the normal queue — never ahead of the person
                  already with the doctor.
                </p>
              </Reveal>
              <Reveal className="info-grid__item" delay={270}>
                <h3>
                  <BarChart3 aria-hidden="true" />
                  Doctor-wise load
                </h3>
                <p>
                  Today&apos;s totals, waiting and completed counts per doctor, plus daily flow
                  analytics for the OPD in-charge.
                </p>
              </Reveal>
            </div>

            <Reveal className="cta-band" style={{ marginTop: 40 }}>
              <div>
                <h2>Ready for a calmer OPD?</h2>
                <p>
                  Create a patient account to book your first appointment, or sign in with a
                  staff account to open the control panel.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Link href="/register" className="btn btn--secondary">
                  Create patient account
                  <ArrowRight aria-hidden="true" />
                </Link>
                <Link href="/login" className="btn btn--secondary">
                  Staff login
                </Link>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <span>Smart Hospital OPD &amp; Queue Management System</span>
        </div>
      </footer>
    </>
  );
}
