import { rollValue, validateResults } from './exam-result-data.js';

const $ = id => document.getElementById(id);
const root = () => $('examAdmin');
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);
const fields = {
  rollCode: 'Roll Code', rollNumber: 'Roll Number', studentName: 'Student Name',
  fatherName: 'Father Name (optional)', className: 'Class', exam: 'Examination',
};
const subjectFields = {
  name: 'Subject', full: 'Full marks', pass: 'Pass marks (optional)',
  theory: 'Theory / objective marks', practical: 'Practical marks (optional)',
};
const columns = ['rollCode', 'rollNumber', 'studentName', 'fatherName', 'className', 'exam', 'subject', 'full', 'pass', 'theory', 'practical'];
let records = [];
let pending = [];
let editing = '';
let busy = false;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  let closed = false;
  text = text.replace(/^\uFEFF/, '') + '\n';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else value += char;
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(value.trim());
      value = '';
      closed = false;
      if (char === ',') continue;
      if (char === '\r' && text[i + 1] === '\n') i++;
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else if (char === '"' && !value && !closed) {
      quoted = true;
    } else {
      if (char === '"' || (closed && char !== ' ' && char !== '\t')) throw new Error('Invalid CSV quoting');
      value += char;
    }
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  const headers = rows.shift() || [];
  const required = columns.filter(key => !['fatherName', 'pass', 'practical'].includes(key));
  if (new Set(headers).size !== headers.length || required.some(key => !headers.includes(key))) {
    throw new Error('CSV columns must match the sample. Father name, pass marks and practical marks are optional.');
  }

  const students = new Map();
  rows.forEach((cells, index) => {
    try {
      if (cells.length !== headers.length) throw new Error('Column count does not match the header');
      const entry = Object.fromEntries(headers.map((key, i) => [key, cells[i]]));
      const rollCode = rollValue(entry.rollCode);
      const rollNumber = rollValue(entry.rollNumber);
      const key = rollCode + '_' + rollNumber;
      const details = {rollCode, rollNumber, studentName: entry.studentName, fatherName: entry.fatherName || '',
        className: entry.className, exam: entry.exam};
      const existing = students.get(key) || {...details, subjects: []};
      if (Object.keys(details).some(field => existing[field] !== details[field])) throw new Error('Conflicting details for ' + key);
      existing.subjects.push({name: entry.subject, full: entry.full, pass: entry.pass, theory: entry.theory, practical: entry.practical});
      students.set(key, existing);
    } catch (error) {
      throw new Error(`CSV record ${index + 2}: ${error.message}`);
    }
  });
  return [...students.values()];
}

async function api(payload) {
  const response = await fetch('/api/results', {
    method: payload ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    headers: {'Content-Type': 'application/json', 'X-Requested-With': 'sk-admin'},
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 || response.status === 403) throw new Error('Admin session expired or access denied. Sign in again.');
  if (!response.ok || !data.ok) throw new Error(data.error || 'Request failed. Check the result list and try again.');
  return data;
}

const status = message => { $('exStatus').textContent = message; };

async function run(task) {
  if (busy) return;
  busy = true;
  root().setAttribute('aria-busy', 'true');
  try {
    await task();
  } catch (error) {
    status(error.name === 'TimeoutError'
      ? 'Request timed out. Refresh the result list before retrying.'
      : error.message || 'Request failed. Please try again.');
  } finally {
    root().setAttribute('aria-busy', 'false');
    busy = false;
  }
}

function addSubject(subject = {}) {
  if ($('exSubjects').children.length >= 20) return;
  const row = document.createElement('div');
  row.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:6px;margin:8px 0';
  row.innerHTML = Object.entries(subjectFields).map(([key, label]) => {
    const type = key === 'name' ? 'text' : 'number';
    const required = ['name', 'full', 'theory'].includes(key) ? 'required' : '';
    return `<label>${label}<input data-k="${key}" type="${type}" min="0" max="10000" step="0.01" ${required}
      value="${escape(subject[key])}" style="width:100%"></label>`;
  }).join('') + '<button type="button" class="secondary">Remove</button>';
  row.querySelector('button').onclick = () => row.remove();
  $('exSubjects').append(row);
}

function fill(result = {}) {
  editing = result.key || '';
  $('exMode').textContent = editing ? 'Editing ' + result.rollCode + '/' + result.rollNumber : 'New draft';
  for (const key of Object.keys(fields)) {
    const input = $('ex_' + key);
    input.value = result[key] ?? '';
    input.readOnly = !!editing && ['rollCode', 'rollNumber', 'exam'].includes(key);
  }
  $('exSubjects').replaceChildren();
  (result.subjects || [{}]).forEach(addSubject);
}

function render() {
  const query = $('exSearch').value.trim().toLowerCase();
  $('exList').innerHTML = records.filter(record => [record.studentName, record.rollCode, record.rollNumber, record.exam]
    .join(' ').toLowerCase().includes(query)).map(record => `
      <div style="padding:10px;border-bottom:1px solid var(--border,#888)">
        <label><input type="checkbox" data-key="${escape(record.key)}"> <b>${escape(record.studentName)}</b> · ${escape(record.rollCode)}/${escape(record.rollNumber)}</label>
        <p>${escape(record.exam)} · ${escape(record.total)}/${escape(record.full)} · ${record.published ? 'Published' : 'Draft'} ${escape(record.division || '')}</p>
        <button type="button" class="secondary" data-edit="${escape(record.key)}">Edit</button>
        <details><summary>Marks & student access</summary>
          <ul>${(record.subjects || []).map(s => `<li>${escape(s.name)} · ${escape(s.total)}/${escape(s.full)}</li>`).join('')}</ul>
          <p>${record.accessCode ? 'Private access code: <code>' + escape(record.accessCode) + '</code>' : 'Legacy result · use roll details'}</p>
          ${record.accessCode ? `<button type="button" class="secondary" data-copy="${escape(record.key)}">Copy access code</button>` : ''}
        </details>
      </div>`).join('') || 'No results';
}

async function refresh() {
  records = (await api()).results;
  render();
}

async function refreshAfterSave(message) {
  status(message);
  try {
    await refresh();
  } catch {
    status(message + ' Use Refresh to reload the result list.');
  }
}

function downloadSample() {
  const csv = '\uFEFF' + columns.join(',') + '\r\n'
    + '93000,000001,Demo Student,,10,Objective Practice,Hindi,50,,40,\r\n'
    + '93000,000001,Demo Student,,10,Objective Practice,Science,50,,0,\r\n';
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'SVSP-result-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function bind() {
  $('exAdd').onclick = () => addSubject();
  $('exReset').onclick = () => fill();
  $('exSample').onclick = downloadSample;
  $('exSearch').oninput = render;
  $('exRefresh').onclick = () => run(async () => { await refresh(); status('Result list refreshed'); });
  $('exAll').onclick = () => $('exList').querySelectorAll('[data-key]').forEach(input => { input.checked = true; });
  $('exList').onclick = event => {
    const edit = event.target.closest('[data-edit]');
    const copy = event.target.closest('[data-copy]');
    if (edit && !busy) {
      fill(records.find(r => r.key === edit.dataset.edit));
      $('exForm').scrollIntoView();
    }
    if (copy) run(async () => {
      await navigator.clipboard.writeText(records.find(r => r.key === copy.dataset.copy).accessCode);
      status('Access code copied. Share it privately with the student.');
    });
  };

  $('exForm').onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const result = Object.fromEntries(Object.keys(fields).map(key => [key, $('ex_' + key).value]));
      result.subjects = [...$('exSubjects').children].map(row => Object.fromEntries(
        [...row.querySelectorAll('[data-k]')].map(input => [input.dataset.k, input.value]),
      ));
      const [validated] = validateResults([result]);
      const found = records.find(r => r.key === validated.key);
      if (found && editing !== validated.key) throw new Error('This roll pair exists. Select Edit from Manage Results.');
      if (found?.published && !confirm('Save changes to this published result? Students will see the updated marks.')) return;
      await api({action: 'save', results: [validated], allowNameCorrection: editing === validated.key});
      if (!editing) fill();
      await refreshAfterSave(found?.published ? 'Published result updated.' : 'Draft saved. Review it under Manage Results, then publish.');
    });
  };

  $('exFile').onchange = () => {
    pending = [];
    $('exImport').disabled = true;
    $('exPreview').replaceChildren();
    if (busy) return;
    run(async () => {
      const file = $('exFile').files[0];
      if (!file) return;
      if (file.size > 5e6) throw new Error('File exceeds 5 MB');
      const text = await file.text();
      const rows = file.name.toLowerCase().endsWith('.json') ? JSON.parse(text.replace(/^\uFEFF/, '')) : parseCsv(text);
      pending = validateResults(rows);
      $('exPreview').innerHTML = `<p>${pending.length} students ready. Check roll numbers and totals:</p><ul>`
        + pending.map(r => `<li>${escape(r.studentName)} · ${r.rollCode}/${r.rollNumber} · ${escape(r.exam)} · ${r.total}/${r.full}</li>`).join('')
        + '</ul>';
      $('exImport').disabled = false;
      status('Import preview ready');
    });
  };

  $('exImport').onclick = () => run(async () => {
    if (!pending.length || !confirm(`Import ${pending.length} results? New records are drafts. Existing published marks may be updated.`)) return;
    await api({action: 'save', results: pending});
    const count = pending.length;
    pending = [];
    $('exFile').value = '';
    $('exPreview').replaceChildren();
    $('exImport').disabled = true;
    await refreshAfterSave(`${count} results saved. Review publication status in Manage Results.`);
  });

  root().querySelectorAll('[data-action]').forEach(button => {
    button.onclick = () => run(async () => {
      const keys = [...$('exList').querySelectorAll('[data-key]:checked')].map(input => input.dataset.key);
      if (!keys.length || keys.length > 100) throw new Error('Select 1–100 results');
      if (!confirm(button.textContent + ' ' + keys.length + ' results?')) return;
      await api({action: button.dataset.action, keys});
      await refreshAfterSave(button.textContent + ' completed for ' + keys.length + ' results.');
    });
  });
}

function open() {
  if (root().dataset.ready) return run(refresh);
  root().dataset.ready = '1';
  root().innerHTML = `
    <h2>Exam Results</h2>
    <p id="exStatus" role="status"></p>
    <form id="exForm" style="display:grid;gap:8px">
      <h3 id="exMode">New draft</h3>
      ${Object.entries(fields).map(([key, label]) => `<label>${label}
        <input id="ex_${key}" ${key === 'fatherName' ? '' : 'required'}
          ${key.startsWith('roll') ? 'inputmode="numeric" maxlength="16"' : 'maxlength="120"'} style="width:100%">
        </label>`).join('')}
      <h3>Subject marks</h3>
      <p>For objective-only results, leave pass marks blank. Enter 0 for a student who scored zero.</p>
      <div id="exSubjects"></div>
      <button type="button" class="secondary" id="exAdd">+ Add Subject</button>
      <button class="primary" type="submit">Save Result</button>
      <button class="secondary" type="button" id="exReset">New / Clear</button>
    </form>
    <hr><h3>Bulk import</h3>
    <p>Import up to 100 students at once. Keep both roll columns as text in Excel to preserve leading zeros.</p>
    <button class="secondary" id="exSample">Download Sample CSV</button>
    <input type="file" id="exFile" aria-label="Result file" accept=".csv,.json" style="display:block;margin:12px 0">
    <div id="exPreview"></div><button class="primary" id="exImport" disabled>Save imported results</button>
    <hr><h3>Manage Results</h3>
    <input id="exSearch" aria-label="Search results" placeholder="Search name / roll / exam" style="width:100%">
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0">
      <button class="secondary" id="exRefresh">Refresh</button>
      <button class="secondary" id="exAll">Select all visible</button>
      <button class="secondary" data-action="publish">Publish</button>
      <button class="secondary" data-action="unpublish">Unpublish</button>
      <button class="secondary" data-action="delete">Delete</button>
    </div><div id="exList"></div>`;
  fill();
  bind();
  run(refresh);
}

window.SVSPExamAdmin = {open};
