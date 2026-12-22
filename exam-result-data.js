const optional = value => value == null || String(value).trim() === '';

export function rollValue(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw new Error('Enter a valid roll code and number');
  const roll = String(value).trim().replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966));
  if (!/^\d{1,16}$/.test(roll)) throw new Error('Roll code and number must contain 1–16 digits');
  return roll;
}

function label(value, name, max = 120) {
  const result = typeof value === 'string' || Number.isSafeInteger(value) ? String(value).trim() : '';
  if (!result || result.length > max || /[\x00-\x1F\x7F]/.test(result)) throw new Error('Invalid ' + name);
  return result;
}

function marks(value, field) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text) || Number(text) > 10000) throw new Error('Invalid ' + field);
  return Number(text);
}

const round = value => Math.round(value * 100) / 100;

export function normalizeResult(input) {
  const r = input || {};
  const rollCode = rollValue(r.rollCode);
  const rollNumber = rollValue(r.rollNumber);
  const studentName = label(r.studentName, 'student name');
  const fatherName = optional(r.fatherName) ? '' : label(r.fatherName, 'father name');
  const className = label(r.className, 'class', 40);
  const exam = label(r.exam, 'exam name');
  if (!Array.isArray(r.subjects) || !r.subjects.length || r.subjects.length > 20) {
    throw new Error('Provide 1–20 subjects');
  }

  const subjects = r.subjects.map(subject => {
    const s = subject || {};
    const name = label(s.name, 'subject name', 80);
    const full = marks(s.full, name + ' full marks');
    const pass = optional(s.pass) ? null : marks(s.pass, name + ' pass marks');
    const theory = marks(s.theory, name + ' theory/objective marks');
    const practical = optional(s.practical) ? 0 : marks(s.practical, name + ' practical marks');
    const total = round(theory + practical);
    if (!full || pass > full || total > full) throw new Error('Please check full marks for ' + name);
    return {name, full, pass, theory, practical, total};
  });
  if (new Set(subjects.map(s => s.name.toLowerCase().normalize())).size !== subjects.length) {
    throw new Error('A subject was entered twice');
  }

  const full = round(subjects.reduce((sum, s) => sum + s.full, 0));
  const total = round(subjects.reduce((sum, s) => sum + s.total, 0));
  const percentage = round(total / full * 100);
  let division = '';
  if (subjects.every(s => s.pass !== null)) {
    division = subjects.some(s => s.total < s.pass) ? 'FAIL'
      : percentage >= 60 ? 'FIRST DIVISION' : percentage >= 45 ? 'SECOND DIVISION' : 'PASS';
  }
  return {key: rollCode + '_' + rollNumber, rollCode, rollNumber, exam, studentName, fatherName,
    className, subjects, full, total, percentage, division};
}

export function validateResults(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new Error('Provide 1–100 students at a time');
  const keys = new Set();
  return rows.map((row, index) => {
    try {
      const result = normalizeResult(row);
      if (keys.has(result.key)) throw new Error('Duplicate roll code and roll number');
      keys.add(result.key);
      return result;
    } catch (error) {
      throw new Error(`Record ${index + 1} (${String(row?.studentName ?? '').slice(0, 60) || 'unnamed'}): ${error.message}`);
    }
  });
}
