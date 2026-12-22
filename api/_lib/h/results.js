import { timingSafeEqual } from 'node:crypto';
import { authUser, body, dbGet } from '../fb.js';

const notFound = { ok: false, error: 'Check your roll details and access code. The result may still be awaiting publication.' };

function roll(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return '';
  const text = String(value).trim().replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966));
  return /^\d{1,16}$/.test(text) ? text : '';
}

function matchesCode(expected, input) {
  if (!expected) return true;
  const code = typeof input === 'string' ? input.trim().toUpperCase() : '';
  return /^[0-9A-F]{16}$/.test(code) && /^[0-9A-F]{16}$/.test(expected) &&
    timingSafeEqual(Buffer.from(code, 'hex'), Buffer.from(expected, 'hex'));
}

function studentResult(record) {
  const fields = ['school', 'exam', 'studentName', 'fatherName', 'className', 'rollCode', 'rollNumber',
    'uniqueId', 'registrationNumber', 'full', 'total', 'percentage', 'division', 'note'];
  const subjectFields = ['name', 'full', 'pass', 'theory', 'practical', 'total'];
  const pick = (source, keys) => Object.fromEntries(keys.map(key => [key, source[key]]));
  return { ...pick(record, fields), subjects: record.subjects.map(s => pick(s, subjectFields)) };
}

export function createHandler({ authenticate = authUser, get = dbGet } = {}) {
  const limits = new Map();
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }
    try {
      const user = await authenticate(req, res);
      if (!user) return;
      const request = body(req);
      const code = roll(request.rollCode);
      const number = roll(request.rollNumber);
      if (!code || !number) return res.status(400).json({ ok: false, error: 'Enter valid roll code and roll number.' });

      const now = Date.now();
      for (const [key, entry] of limits) if (entry.until <= now) limits.delete(key);
      const attempts = limits.get(user.uid) || { count: 0, until: now + 600000 };
      if (attempts.count >= 15) {
        const seconds = Math.ceil((attempts.until - now) / 1000);
        res.setHeader('Retry-After', String(seconds));
        return res.status(429).json({ ok: false, error: `Too many searches. Try again in ${Math.ceil(seconds / 60)} minute(s).` });
      }
      attempts.count += 1;
      limits.set(user.uid, attempts);

      const result = await get('examResults/' + code + '_' + number);
      if (!result || result.published !== true || !Array.isArray(result.subjects) || !result.subjects.length ||
          !matchesCode(result.accessCode, request.accessCode)) return res.status(404).json(notFound);
      return res.status(200).json({ ok: true, result: studentResult(result) });
    } catch (error) {
      console.error('Exam result lookup failed', error);
      return res.status(502).json({ ok: false, error: 'Unable to load the result right now. Please try again.' });
    }
  };
}

export default createHandler();
