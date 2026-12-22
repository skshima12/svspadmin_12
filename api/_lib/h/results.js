import { createHash, randomBytes } from 'node:crypto';
import { requireAdmin } from '../admin.js';
import { dbGet, dbUpdateIfCurrent, readJson, send } from '../core.js';
import { validateResults } from '../../../exam-result-data.js';

class ResultInputError extends Error {}

function buildUpdate(body) {
  if (body.action === 'save') {
    let results;
    try {
      results = validateResults(body.results);
    } catch (error) {
      throw new ResultInputError(error.message);
    }
    return existing => {
      for (const result of results) {
        const previous = existing[result.key];
        if (previous?.exam && previous.exam.trim().normalize().toLowerCase() !== result.exam.normalize().toLowerCase()) {
          throw new ResultInputError(`Roll ${result.rollCode}/${result.rollNumber} already has a result for "${previous.exam}".`);
        }
        if (previous?.studentName && previous.studentName.trim().normalize().toLowerCase() !== result.studentName.normalize().toLowerCase()
            && body.allowNameCorrection !== true) {
          throw new ResultInputError(`Roll ${result.rollCode}/${result.rollNumber} is assigned to "${previous.studentName}". Open Edit to correct the name.`);
        }
        const id = createHash('sha256').update(result.key).digest('hex').slice(0, 20).toUpperCase();
        existing[result.key] = {
          ...previous,
          ...result,
          school: previous?.school || 'Swami Vivekanand Study Point',
          uniqueId: previous?.uniqueId || 'SVSP-' + id,
          registrationNumber: previous?.registrationNumber || 'REG-' + id,
          accessCode: previous?.accessCode || (previous?.published === true ? null : randomBytes(8).toString('hex').toUpperCase()),
          published: previous?.published === true,
          updatedAt: Date.now(),
        };
      }
      return results.length;
    };
  }

  if (!['publish', 'unpublish', 'delete'].includes(body.action)) throw new ResultInputError('Unknown action');
  if (!Array.isArray(body.keys) || !body.keys.length || body.keys.length > 100) {
    throw new ResultInputError('Select 1–100 results');
  }
  const keys = [...new Set(body.keys)];
  if (keys.some(key => typeof key !== 'string' || !/^\d{1,16}_\d{1,16}$/.test(key))) {
    throw new ResultInputError('Invalid roll code or number');
  }
  return existing => {
    for (const key of keys) {
      if (!existing[key]?.studentName || !existing[key]?.subjects?.length) {
        throw new ResultInputError('A selected result no longer exists. Refresh and select it again.');
      }
      if (body.action === 'delete') delete existing[key];
      else existing[key] = { ...existing[key], published: body.action === 'publish', updatedAt: Date.now() };
    }
    return keys.length;
  };
}

export function createHandler({ authorize = requireAdmin, get = dbGet, update = dbUpdateIfCurrent } = {}) {
  return async function handler(req, res) {
    try {
      if (!await authorize(req, res)) return;
      if (req.method === 'GET') {
        const records = Object.values(await get('examResults') || {}).filter(result => result?.studentName);
        return send(res, 200, { ok: true, results: records });
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return send(res, 405, { ok: false, error: 'Method not allowed' });
      }

      const change = buildUpdate(await readJson(req));
      let count;
      const saved = await update('examResults', value => {
        const records = { ...value };
        count = change(records);
        return records;
      });
      if (!saved) return send(res, 409, { ok: false, error: 'Results changed in another request. Refresh and try again.' });
      return send(res, 200, { ok: true, count });
    } catch (error) {
      if (error instanceof ResultInputError) return send(res, 400, { ok: false, error: error.message });
      console.error('Exam results admin request failed', error);
      return send(res, 502, { ok: false, error: 'Results could not be updated. Check the current status and try again.' });
    }
  };
}

export default createHandler();
