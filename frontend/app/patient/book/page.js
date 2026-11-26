'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, CalendarDays, CheckCircle2, Clock, Stethoscope, Ticket } from 'lucide-react';

import PatientShell from '../../../components/PatientShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import Loading from '../../../components/Loading';
import EmptyState from '../../../components/EmptyState';
import { SkeletonRows } from '../../../components/Skeletons';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { toast } from '../../../lib/toast';
import {
  addDaysIso,
  formatClockTime,
  formatDate,
  todayIso
} from '../../../lib/format';

const REASON_TEXT = {
  past: 'This slot has already passed',
  booked: 'Already booked',
  full: 'This session is full'
};

function initials(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default function BookAppointmentPage() {
  return (
    <ProtectedRoute role="patient">
      {(user) => <BookView user={user} />}
    </ProtectedRoute>
  );
}

function BookView({ user }) {
  const [doctors, setDoctors] = useState([]);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [availability, setAvailability] = useState(null);
  const [loadingDoctors, setLoadingDoctors] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState(null);
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [booked, setBooked] = useState(null);

  useEffect(() => {
    let active = true;
    apiFetch('/doctors')
      .then((data) => {
        if (!active) return;
        setDoctors(data.doctors);
        if (data.doctors.length > 0) setDoctorId(String(data.doctors[0].id));
        setLoadingDoctors(false);
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error.message);
        setLoadingDoctors(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAvailability = useCallback(async () => {
    if (!doctorId || !date) return;
    setLoadingSlots(true);
    setLoadError('');
    try {
      const data = await apiFetch(`/doctors/${doctorId}/slots?date=${date}`);
      setAvailability(data);
    } catch (error) {
      setLoadError(error.message);
      setAvailability(null);
    } finally {
      setLoadingSlots(false);
    }
  }, [doctorId, date]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  function resetSelection() {
    setSelected(null);
    setBookingError('');
  }

  function handleDoctorChange(value) {
    setDoctorId(value);
    resetSelection();
    setBooked(null);
  }

  function handleDateChange(event) {
    setDate(event.target.value);
    resetSelection();
    setBooked(null);
  }

  async function confirmBooking() {
    if (!selected) return;
    setBooking(true);
    setBookingError('');
    try {
      const data = await apiFetch('/appointments', {
        method: 'POST',
        body: { schedule_id: selected.scheduleId, slot_time: selected.slotTime },
        token: getToken()
      });
      setBooked(data.appointment);
      toast.success(`Appointment confirmed. Your token is ${data.appointment.token_no}.`);
      resetSelection();
      await loadAvailability();
    } catch (error) {
      setBookingError(error.message);
      // A taken/full slot means the view is stale — refresh it.
      if (error.code === 'SLOT_TAKEN' || error.code === 'SESSION_FULL') {
        resetSelection();
        await loadAvailability();
      }
    } finally {
      setBooking(false);
    }
  }

  const doctor = availability ? availability.doctor : null;
  const sessions = availability ? availability.sessions : [];
  const selectedDoctorName = doctor
    ? doctor.name
    : doctors.find((item) => String(item.id) === String(doctorId))?.name || '';
  const step = booked ? 4 : selected ? 3 : 2;

  return (
    <PatientShell user={user}>
      <div className="page-head">
        <h1>Book an appointment</h1>
        <p>Pick a doctor and date, then choose one of the available slots.</p>
      </div>

      <div className="stepper" aria-label="Booking steps">
        <span className="stepper__step stepper__step--done">
          <span className="stepper__num">1</span>
          <span className="stepper__label">Doctor &amp; date</span>
        </span>
        <span className="stepper__divider" aria-hidden="true" />
        <span
          className={`stepper__step${step === 2 ? ' stepper__step--active' : step > 2 ? ' stepper__step--done' : ''}`}
        >
          <span className="stepper__num">2</span>
          <span className="stepper__label">Time slot</span>
        </span>
        <span className="stepper__divider" aria-hidden="true" />
        <span
          className={`stepper__step${step === 3 ? ' stepper__step--active' : step > 3 ? ' stepper__step--done' : ''}`}
        >
          <span className="stepper__num">3</span>
          <span className="stepper__label">Confirm</span>
        </span>
        <span className="stepper__divider" aria-hidden="true" />
        <span className={`stepper__step${step === 4 ? ' stepper__step--active' : ''}`}>
          <span className="stepper__num">4</span>
          <span className="stepper__label">Token</span>
        </span>
      </div>

      {loadingDoctors ? (
        <Loading label="Loading doctors…" />
      ) : doctors.length === 0 ? (
        <EmptyState icon={Stethoscope} title="No doctors available">
          No doctors are available for booking right now. Please check again later.
        </EmptyState>
      ) : (
        <div className="booking-layout">
          <div>
            <section className="section-card" aria-label="Doctor and date">
              <div className="form-field" style={{ marginBottom: 18 }}>
                <span className="form-label">Choose a doctor</span>
                <div className="doctor-picker">
                  {doctors.map((item) => {
                    const isSelected = String(item.id) === String(doctorId);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`doctor-option${isSelected ? ' doctor-option--selected' : ''}`}
                        onClick={() => handleDoctorChange(String(item.id))}
                        aria-pressed={isSelected}
                      >
                        <span className="doctor-avatar" aria-hidden="true">
                          {initials(item.name)}
                        </span>
                        <span>
                          <span className="doctor-option__name">{item.name}</span>
                          <span className="doctor-option__dept">{item.department}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-field" style={{ maxWidth: 280 }}>
                <label className="form-label" htmlFor="book-date">
                  <CalendarDays size={14} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
                  Date
                </label>
                <input
                  id="book-date"
                  type="date"
                  className="input"
                  value={date}
                  min={todayIso()}
                  max={addDaysIso(30)}
                  onChange={handleDateChange}
                />
              </div>
            </section>

            {loadError ? (
              <EmptyState
                icon={Clock}
                title="Could not load availability"
                actions={
                  <button type="button" className="btn btn--secondary" onClick={loadAvailability}>
                    Try again
                  </button>
                }
              >
                {loadError}
              </EmptyState>
            ) : loadingSlots ? (
              <SkeletonRows count={3} />
            ) : sessions.length === 0 ? (
              <EmptyState icon={CalendarDays} title="No sessions on this date">
                {doctor && !doctor.is_active
                  ? 'This doctor is not accepting bookings at the moment.'
                  : `No OPD session is scheduled for ${formatDate(date)}. Try another date.`}
              </EmptyState>
            ) : (
              <div>
                {sessions.map((session) => (
                  <section className="session-block" key={session.id}>
                    <div className="session-block__head">
                      <div>
                        <h2 className="session-block__title">
                          {formatClockTime(session.start_time)} – {formatClockTime(session.end_time)}
                        </h2>
                        <p className="session-meta">
                          {session.slot_minutes} minute slots · {session.slots_available} of{' '}
                          {session.slots.length} free
                        </p>
                      </div>
                    </div>

                    <div className="slot-grid">
                      {session.slots.map((slot) => {
                        const isSelected = selected && selected.slotTime === slot.slot_time;

                        return (
                          <button
                            key={slot.slot_time}
                            type="button"
                            className={`slot${isSelected ? ' slot--selected' : ''}`}
                            disabled={!slot.is_available}
                            title={
                              slot.is_available
                                ? `Book ${formatClockTime(slot.start)}`
                                : REASON_TEXT[slot.reason] || 'Unavailable'
                            }
                            onClick={() =>
                              setSelected({
                                scheduleId: session.id,
                                slotTime: slot.slot_time,
                                start: slot.start,
                                end: slot.end
                              })
                            }
                            aria-pressed={Boolean(isSelected)}
                          >
                            {formatClockTime(slot.start)}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>

          <aside>
            {booked ? (
              <div className="summary">
                <div className="token-card">
                  <p className="token-card__label">Your queue token</p>
                  <p className="token-card__number">{booked.token_no}</p>
                  <p className="token-card__meta">
                    {booked.doctor_name} · {booked.department}
                  </p>
                </div>
                <dl className="detail-list">
                  <div className="detail-list__row">
                    <dt>Date</dt>
                    <dd>{formatDate(booked.slot_time)}</dd>
                  </div>
                  <div className="detail-list__row">
                    <dt>Time</dt>
                    <dd>{formatClockTime(booked.slot_time.split(' ')[1])}</dd>
                  </div>
                  <div className="detail-list__row">
                    <dt>Status</dt>
                    <dd>Booked</dd>
                  </div>
                </dl>
                <p className="alert alert--success summary__note">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  Appointment confirmed. Your token is saved in My appointments.
                </p>
                <Link href="/patient/appointments" className="btn btn--primary btn--block">
                  View my appointments
                </Link>
                <button
                  type="button"
                  className="btn btn--ghost btn--block summary__secondary"
                  onClick={() => setBooked(null)}
                >
                  Book another appointment
                </button>
              </div>
            ) : (
              <div className="summary">
                <h2 className="card__title">
                  <Ticket size={17} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 7 }} />
                  Your selection
                </h2>

                {selected ? (
                  <>
                    <dl className="detail-list">
                      <div className="detail-list__row">
                        <dt>Doctor</dt>
                        <dd>{selectedDoctorName}</dd>
                      </div>
                      <div className="detail-list__row">
                        <dt>Date</dt>
                        <dd>{formatDate(date)}</dd>
                      </div>
                      <div className="detail-list__row">
                        <dt>Time</dt>
                        <dd>
                          {formatClockTime(selected.start)} – {formatClockTime(selected.end)}
                        </dd>
                      </div>
                    </dl>

                    {bookingError ? (
                      <p className="alert alert--error" role="alert">
                        {bookingError}
                      </p>
                    ) : null}

                    <button
                      type="button"
                      className="btn btn--primary btn--block"
                      onClick={confirmBooking}
                      disabled={booking}
                    >
                      <CalendarCheck aria-hidden="true" />
                      {booking ? 'Booking…' : 'Confirm booking'}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--block summary__secondary"
                      onClick={resetSelection}
                      disabled={booking}
                    >
                      Clear selection
                    </button>
                  </>
                ) : (
                  <p className="muted">
                    Choose an available time slot to see the details and confirm your appointment.
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </PatientShell>
  );
}
