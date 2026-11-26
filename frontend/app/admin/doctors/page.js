'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Power, Search, Stethoscope } from 'lucide-react';

import AdminShell from '../../../components/AdminShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import StatusBadge from '../../../components/StatusBadge';
import Loading from '../../../components/Loading';
import EmptyState from '../../../components/EmptyState';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { toast } from '../../../lib/toast';

const EMPTY_FORM = { name: '', department: '', is_active: true };

export default function AdminDoctorsPage() {
  return (
    <ProtectedRoute role="admin">
      {(user) => <DoctorsView user={user} />}
    </ProtectedRoute>
  );
}

function DoctorsView({ user }) {
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [query, setQuery] = useState('');

  const loadDoctors = useCallback(async () => {
    setLoadError('');
    try {
      const data = await apiFetch('/doctors?includeInactive=true', { token: getToken() });
      setDoctors(data.doctors);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDoctors();
  }, [loadDoctors]);

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFieldErrors({});
    setFormError('');
  }

  function openCreate() {
    resetForm();
    setNotice('');
    setFormOpen(true);
  }

  function openEdit(doctor) {
    setEditingId(doctor.id);
    setForm({ name: doctor.name, department: doctor.department, is_active: doctor.is_active });
    setFieldErrors({});
    setFormError('');
    setNotice('');
    setFormOpen(true);
  }

  function handleChange(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setFormError('');
  }

  function validate() {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Doctor name is required.';
    else if (form.name.trim().length < 2) errors.name = 'Name must be at least 2 characters.';
    if (!form.department.trim()) errors.department = 'Department is required.';
    else if (form.department.trim().length < 2) errors.department = 'Department is too short.';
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
      name: form.name.trim(),
      department: form.department.trim(),
      is_active: form.is_active
    };

    setSubmitting(true);
    try {
      if (editingId) {
        await apiFetch(`/doctors/${editingId}`, {
          method: 'PUT',
          body: payload,
          token: getToken()
        });
        setNotice('Doctor updated.');
        toast.success('Doctor updated.');
      } else {
        await apiFetch('/doctors', { method: 'POST', body: payload, token: getToken() });
        setNotice('Doctor added.');
        toast.success('Doctor added.');
      }
      setFormOpen(false);
      resetForm();
      await loadDoctors();
    } catch (error) {
      if (error.details) setFieldErrors(error.details);
      setFormError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(doctor) {
    setBusyId(doctor.id);
    setNotice('');
    setFormError('');
    try {
      await apiFetch(`/doctors/${doctor.id}`, {
        method: 'PUT',
        body: {
          name: doctor.name,
          department: doctor.department,
          is_active: !doctor.is_active
        },
        token: getToken()
      });
      setNotice(`${doctor.name} is now ${doctor.is_active ? 'inactive' : 'active'}.`);
      toast.success(`${doctor.name} is now ${doctor.is_active ? 'inactive' : 'active'}.`);
      await loadDoctors();
    } catch (error) {
      setFormError(error.message);
    } finally {
      setBusyId(null);
    }
  }

  const filteredDoctors = doctors.filter((doctor) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      doctor.name.toLowerCase().includes(needle) ||
      doctor.department.toLowerCase().includes(needle)
    );
  });

  return (
    <AdminShell user={user}>
      <div className="page-head page-head--row">
        <div>
          <span className="eyebrow">Master data</span>
          <h1>Doctors</h1>
          <p>Manage the OPD doctors patients can book with.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={openCreate}>
          <Plus aria-hidden="true" />
          Add doctor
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

      {formOpen ? (
        <section className="section-card" aria-labelledby="doctor-form-title">
          <h2 className="subsection-title" id="doctor-form-title">
            {editingId ? 'Edit doctor' : 'Add a doctor'}
          </h2>

          {formError ? (
            <p className="alert alert--error" role="alert">
              {formError}
            </p>
          ) : null}

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="doctor-name">
                  Doctor name
                </label>
                <input
                  id="doctor-name"
                  name="name"
                  className={`input${fieldErrors.name ? ' input--invalid' : ''}`}
                  value={form.name}
                  onChange={handleChange}
                  placeholder="Dr. Meera Krishnan"
                  disabled={submitting}
                  aria-invalid={fieldErrors.name ? 'true' : 'false'}
                  required
                />
                {fieldErrors.name ? <span className="form-error">{fieldErrors.name}</span> : null}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="doctor-department">
                  Department
                </label>
                <input
                  id="doctor-department"
                  name="department"
                  className={`input${fieldErrors.department ? ' input--invalid' : ''}`}
                  value={form.department}
                  onChange={handleChange}
                  placeholder="General Medicine"
                  disabled={submitting}
                  aria-invalid={fieldErrors.department ? 'true' : 'false'}
                  required
                />
                {fieldErrors.department ? (
                  <span className="form-error">{fieldErrors.department}</span>
                ) : null}
              </div>

              {editingId ? (
                <div className="form-field form-field--checkbox">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      name="is_active"
                      checked={form.is_active}
                      onChange={handleChange}
                      disabled={submitting}
                    />
                    <span>Available for booking</span>
                  </label>
                  <span className="form-hint">
                    Inactive doctors are hidden from patients but keep their history.
                  </span>
                </div>
              ) : null}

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
                  {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Add doctor'}
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      {loading ? (
        <Loading label="Loading doctors…" />
      ) : loadError ? (
        <div className="empty-state">
          <p className="alert alert--error" role="alert">
            {loadError}
          </p>
          <button type="button" className="btn btn--secondary" onClick={loadDoctors}>
            Try again
          </button>
        </div>
      ) : doctors.length === 0 ? (
        <EmptyState
          icon={Stethoscope}
          title="No doctors yet"
          actions={
            <button type="button" className="btn btn--primary" onClick={openCreate}>
              Add the first doctor
            </button>
          }
        >
          Add a doctor to start opening OPD schedules and accepting bookings.
        </EmptyState>
      ) : (
        <>
          <div className="list-toolbar">
            <div className="search-field">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                className="input"
                placeholder="Search by doctor or department"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search doctors"
              />
            </div>
            <span className="muted">
              {filteredDoctors.length} of {doctors.length} doctors
            </span>
          </div>

          {filteredDoctors.length === 0 ? (
            <EmptyState icon={Search} title="No doctors match your search">
              Try a different name or department, or clear the search field.
            </EmptyState>
          ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Doctor</th>
                <th scope="col">Department</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredDoctors.map((doctor) => (
                <tr key={doctor.id}>
                  <td>
                    <span className="table__primary">{doctor.name}</span>
                  </td>
                  <td>{doctor.department}</td>
                  <td>
                    <StatusBadge status={doctor.is_active ? 'active' : 'inactive'} />
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => openEdit(doctor)}
                        disabled={busyId === doctor.id}
                      >
                        <Pencil aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => toggleActive(doctor)}
                        disabled={busyId === doctor.id}
                      >
                        <Power aria-hidden="true" />
                        {busyId === doctor.id
                          ? 'Saving…'
                          : doctor.is_active
                            ? 'Deactivate'
                            : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
