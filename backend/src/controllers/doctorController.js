'use strict';

const { query, queryOne } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const { parsePositiveInt } = require('../utils/parsePositiveInt');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const { normalizeText } = require('../utils/validation');

const DOCTOR_COLUMNS = 'id, name, department, is_active, created_at';

/**
 * GET /api/doctors
 * Publicly lists active doctors (what patients may book).
 * Admins can add `?includeInactive=true` to see the full register.
 */
const listDoctors = asyncHandler(async (req, res) => {
  const wantsInactive = req.query.includeInactive === 'true';
  const includeInactive = wantsInactive && req.user && req.user.role === 'admin';

  const rows = await query(
    `SELECT ${DOCTOR_COLUMNS}
       FROM doctors
      ${includeInactive ? '' : 'WHERE is_active = 1'}
      ORDER BY name ASC`
  );

  return sendSuccess(res, {
    doctors: rows.map((row) => ({ ...row, is_active: Boolean(row.is_active) }))
  });
});

/**
 * POST /api/doctors (admin)
 */
const createDoctor = asyncHandler(async (req, res) => {
  const name = normalizeText(req.body.name);
  const department = normalizeText(req.body.department);
  const isActive = req.body.is_active === undefined ? true : Boolean(req.body.is_active);

  let result;
  try {
    result = await query(
      'INSERT INTO doctors (name, department, is_active) VALUES (?, ?, ?)',
      [name, department, isActive ? 1 : 0]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw httpError(
        409,
        'DOCTOR_EXISTS',
        'A doctor with this name already exists in that department.'
      );
    }
    throw error;
  }

  const doctor = await queryOne(`SELECT ${DOCTOR_COLUMNS} FROM doctors WHERE id = ?`, [
    result.insertId
  ]);

  return sendSuccess(
    res,
    { doctor: { ...doctor, is_active: Boolean(doctor.is_active) } },
    201
  );
});

/**
 * PUT /api/doctors/:id (admin)
 * Edits the name/department and activates or deactivates the doctor.
 */
const updateDoctor = asyncHandler(async (req, res) => {
  const doctorId = parsePositiveInt(req.params.id, 'doctor');

  const existing = await queryOne('SELECT id, is_active FROM doctors WHERE id = ?', [doctorId]);
  if (!existing) {
    throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
  }

  const name = normalizeText(req.body.name);
  const department = normalizeText(req.body.department);
  const isActive =
    req.body.is_active === undefined ? Boolean(existing.is_active) : Boolean(req.body.is_active);

  try {
    await query(
      'UPDATE doctors SET name = ?, department = ?, is_active = ? WHERE id = ?',
      [name, department, isActive ? 1 : 0, doctorId]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw httpError(
        409,
        'DOCTOR_EXISTS',
        'Another doctor with this name already exists in that department.'
      );
    }
    throw error;
  }

  const doctor = await queryOne(`SELECT ${DOCTOR_COLUMNS} FROM doctors WHERE id = ?`, [doctorId]);
  return sendSuccess(res, { doctor: { ...doctor, is_active: Boolean(doctor.is_active) } });
});

module.exports = { listDoctors, createDoctor, updateDoctor };
