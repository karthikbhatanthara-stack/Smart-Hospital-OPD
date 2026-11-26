'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, CalendarRange, Pencil, Plus, Trash2 } from 'lucide-react';

import AdminShell from '../../../components/AdminShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import Loading from '../../../components/Loading';
import EmptyState from '../../../components/EmptyState';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { toast } from '../../../lib/toast';

const EMPTY_FORM = {
  date: '',
  start_time: '09:00',
  end_time: '12:00',
  slot_minutes: '15',
  max_patients: '12'
};

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function toMinutes(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
}

/** Mirrors the server rule: a session offers floor(duration / slot) slots. */
function slotCount(start, end, slotMinutes) {
  const duration = toMinutes(end) - toMinutes(start);
  const slot = Number(slotMinutes);
  if (!Number.isFinite(duration) || !Number.isFinite(slot) || duration <= 0 || slot <= 0) return 0;
  return Math.floor(duration / slot);
}

function prettyTime(time) {
  return String(time || '').slice(0, 5);
}

export default function AdminSchedulesPage() {
  return (
    <ProtectedRoute role="admin">
      {(user) => <SchedulesView user={user} />}
    </ProtectedRoute>
  );
}

function SchedulesView({ user }) {
  const [doctors, setDoctors] = useState([]);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [form, setForm] = useState({ ...EMPTY_FORM, date: todayIso() });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const selectedDoctor = useMemo(
    () => doctors.find((doctor) => String(doctor.id) === String(doctorId)) || null,
    [doctors, doctorId]
  );

  // Load doctors once.
  useEffect(() => {
    let active = true;
    apiFetch('/doctors?includeInactive=true', { token: getToken() })
      .then((data) => {
        if (!active) return;
        setDoctors(data.doctors);
        if (data.doctors.length > 0) setDoctorId(String(data.doctors[0].id));
        else setLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(error.message);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadSchedules = useCallback(async () => {
    if (!doctorId) return;
    setLoadError('');
    setLoading(true);
    try {
      const data = await apiFetch(`/doctors/${doctorId}/schedules?date=${date}`, {
        token: getToken()
      });
      setSchedules(data.schedules);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, [doctorId, date]);

  useEffect(() => {
    if (doctorId) loadSchedules();
  }, [doctorId, date, loadSchedules]);

  function resetForm() {
    setForm({ ...EMPTY_FORM, date });
    setEditing(null);
    setFieldErrors({});
    setFormError('');
  }

  function openCreate() {
    resetForm();
    setNotice('');
    setFormOpen(true);
  }

  function openEdit(schedule) {
    setEditing(schedule);
    setForm({
      date: schedule.date,
      start_time: prettyTime(schedule.start_time),
      end_time: prettyTime(schedule.end_time),
      slot_minutes: String(schedule.slot_minutes),
      max_patients: String(schedule.max_patients)
    });
    setFieldErrors({});
    setFormError('');
    setNotice('');
    setFormOpen(true);
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setFormError('');
  }

  function validate() {
    const errors = {};

    if (!form.date) errors.date = 'Date is required.';
    else if (form.date < todayIso()) errors.date = 'Choose today or a future date.';

    if (!form.start_time) errors.start_time = 'Start time is required.';
    if (!form.end_time) errors.end_time = 'End time is required.';
    if (form.start_time && form.end_time && toMinutes(form.end_time) <= toMinutes(form.start_time)) {
      errors.end_time = 'End time must be after the start time.';
    }

    const slots = slotCount(form.start_time, form.end_time, form.slot_minutes);
    const slotMinutes = Number(form.slot_minutes);
    if (!slotMinutes || slotMinutes < 5 || slotMinutes > 240) {
      errors.slot_minutes = 'Slot length must be between 5 and 240 minutes.';
    } else if (slots < 1 && !errors.end_time) {
      errors.slot_minutes = 'The session is shorter than one slot.';
    }

    const maxPatients = Number(form.max_patients);
    if (!maxPatients || maxPatients < 1) errors.max_patients = 'Patient limit is required.';
    else if (slots > 0 && maxPatients > slots) {
      errors.max_patients = `This session has only ${slots} slot(s).`;
    }

    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');
    setNotice('');

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const payload = {
      date: form.date,
      start_time: form.start_time,
      end_time: form.end_time,
      slot_minutes: Number(form.slot_minutes),
      max_patients: Number(form.max_patients)
    };

    setSubmitting(true);
    try {
      if (editing) {
        await apiFetch(`/schedules/${editing.id}`, {
          method: 'PUT',
          body: payload,
          token: getToken()
        });
        setNotice('Schedule updated.');
        toast.success('Schedule updated.');
      } else {
        await apiFetch('/schedules', {
          method: 'POST',
          body: { ...payload, doctor_id: Number(doctorId) },
          token: getToken()
        });
        setNotice('Schedule added.');
        toast.success('Schedule added.');
      }
      setFormOpen(false);
      resetForm();
      if (form.date !== date) setDate(form.date);
      else await loadSchedules();
    } catch (error) {
      if (error.details) setFieldErrors(error.details);
      setFormError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(schedule) {
    setDeletingId(schedule.id);
    setNotice('');
    setFormError('');
    try {
      await apiFetch(`/schedules/${schedule.id}`, { method: 'DELETE', token: getToken() });
      setNotice('Schedule deleted.');
      toast.success('Schedule deleted.');
      setConfirmingId(null);
      await loadSchedules();
    } catch (error) {
      setFormError(error.message);
    } finally {
      setDeletingId(null);
    }
  }

  const previewSlots = slotCount(form.start_time, form.end_time, form.slot_minutes);
  const bookedCount = editing ? editing.booked_count : 0;
  const structuralLocked = Boolean(editing) && bookedCount > 0;

  return (
    <AdminShell user={user}>
      <div className="page-head page-head--row">
        <div>
          <span className="eyebrow">OPD planning</span>
          <h1>Schedules</h1>
          <p>Create the OPD sessions patients book their slots from.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={openCreate} disabled={!doctorId}>
          <Plus aria-hidden="true" />
          Add schedule
        </button>
      </div>

      {notice ? (
        <p className="alert alert--success" role="status">
          {notice}
        </p>
      ) : null}

      {formError && !formOpen ? (
        <p className="alert alert--error" role="alert">
          {formError}
        </p>
      ) : null}

      <section className="section-card" aria-label="Choose doctor and date">
        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="schedule-doctor">
              Doctor
            </label>
            <select
              id="schedule-doctor"
              className="input"
              value={doctorId}
              onChange={(event) => {
                setDoctorId(event.target.value);
                setConfirmingId(null);
              }}
            >
              {doctors.length === 0 ? <option value="">No doctors available</option> : null}
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name} — {doctor.department}
                  {doctor.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="schedule-date">
              Date
            </label>
            <input
              id="schedule-date"
              type="date"
              className="input"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setConfirmingId(null);
              }}
            />
          </div>
        </div>
      </section>

      {formOpen ? (
        <section className="section-card" aria-labelledby="schedule-form-title">
          <h2 className="subsection-title" id="schedule-form-title">
            {editing ? `Edit session for ${selectedDoctor ? selectedDoctor.name : 'doctor'}` : 'New session'}
          </h2>

          {structuralLocked ? (
            <p className="alert alert--warning">
              {bookedCount} appointment(s) are booked into this session, so its date, times and
              slot length are locked. You can still change the patient limit.
            </p>
          ) : null}

          {formError ? (
            <p className="alert alert--error" role="alert">
              {formError}
            </p>
          ) : null}

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-grid form-grid--3">
              <div className="form-field">
                <label className="form-label" htmlFor="sched-date">
                  Date
                </label>
                <input
                  id="sched-date"
                  name="date"
                  type="date"
                  className={`input${fieldErrors.date ? ' input--invalid' : ''}`}
                  value={form.date}
                  onChange={handleChange}
                  disabled={submitting || structuralLocked}
                  required
                />
                {fieldErrors.date ? <span className="form-error">{fieldErrors.date}</span> : null}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="sched-start">
                  Start time
                </label>
                <input
                  id="sched-start"
                  name="start_time"
                  type="time"
                  className={`input${fieldErrors.start_time ? ' input--invalid' : ''}`}
                  value={form.start_time}
                  onChange={handleChange}
                  disabled={submitting || structuralLocked}
                  required
                />
                {fieldErrors.start_time ? (
                  <span className="form-error">{fieldErrors.start_time}</span>
                ) : null}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="sched-end">
                  End time
                </label>
                <input
                  id="sched-end"
                  name="end_time"
                  type="time"
                  className={`input${fieldErrors.end_time ? ' input--invalid' : ''}`}
                  value={form.end_time}
                  onChange={handleChange}
                  disabled={submitting || structuralLocked}
                  required
                />
                {fieldErrors.end_time ? (
                  <span className="form-error">{fieldErrors.end_time}</span>
                ) : null}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="sched-slot">
                  Slot length (minutes)
                </label>
                <input
                  id="sched-slot"
                  name="slot_minutes"
                  type="number"
                  min="5"
                  max="240"
                  step="5"
                  className={`input${fieldErrors.slot_minutes ? ' input--invalid' : ''}`}
                  value={form.slot_minutes}
                  onChange={handleChange}
                  disabled={submitting || structuralLocked}
                  required
                />
                {fieldErrors.slot_minutes ? (
                  <span className="form-error">{fieldErrors.slot_minutes}</span>
                ) : null}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="sched-max">
                  Patient limit
                </label>
                <input
                  id="sched-max"
                  name="max_patients"
                  type="number"
                  min="1"
                  max="500"
                  className={`input${fieldErrors.max_patients ? ' input--invalid' : ''}`}
                  value={form.max_patients}
                  onChange={handleChange}
                  disabled={submitting}
                  required
                />
                {fieldErrors.max_patients ? (
                  <span className="form-error">{fieldErrors.max_patients}</span>
                ) : null}
              </div>

              <div className="form-field form-field--preview">
                <span className="form-label">Session preview</span>
                <span className="preview-value">
                  {previewSlots} slot{previewSlots === 1 ? '' : 's'} ·{' '}
                  {prettyTime(form.start_time)}–{prettyTime(form.end_time)}
                </span>
                <span className="form-hint">Slots are generated automatically.</span>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={submitting}>
                  {submitting ? 'Saving…' : editing ? 'Save changes' : 'Add schedule'}
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      {loading ? (
        <Loading label="Loading schedules…" />
      ) : loadError ? (
        <div className="empty-state">
          <p className="alert alert--error" role="alert">
            {loadError}
          </p>
          <button type="button" className="btn btn--secondary" onClick={loadSchedules}>
            Try again
          </button>
        </div>
      ) : schedules.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="No sessions on this date"
          actions={
            <button type="button" className="btn btn--primary" onClick={openCreate} disabled={!doctorId}>
              <CalendarPlus aria-hidden="true" />
              Add schedule
            </button>
          }
        >
          No sessions for this doctor on the selected date. Add one to open bookings for patients.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Session</th>
                <th scope="col">Slot length</th>
                <th scope="col">Booked</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((schedule) => (
                <tr key={schedule.id}>
                  <td>
                    <span className="table__primary">
                      {prettyTime(schedule.start_time)}–{prettyTime(schedule.end_time)}
                    </span>
                    <span className="table__meta block">{schedule.date}</span>
                  </td>
                  <td>{schedule.slot_minutes} min</td>
                  <td>
                    {schedule.booked_count} / {schedule.max_patients}
                    <span className="table__meta block">{schedule.slot_count} slots</span>
                  </td>
                  <td>
                    {confirmingId === schedule.id ? (
                      <div className="inline-confirm">
                        <span>Delete this session?</span>
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          onClick={() => handleDelete(schedule)}
                          disabled={deletingId === schedule.id}
                        >
                          {deletingId === schedule.id ? 'Deleting…' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => setConfirmingId(null)}
                          disabled={deletingId === schedule.id}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => openEdit(schedule)}
                        >
                          <Pencil aria-hidden="true" />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => {
                            setConfirmingId(schedule.id);
                            setFormError('');
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
