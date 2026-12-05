'use strict';

const key = 'career-search-tracker-v1';
const statuses = ['Applied', 'Interview Scheduled', 'Interviewed', 'Offer', 'Accepted', 'Rejected', 'Withdrawn', 'Archived'];
const tracks = ['Project & Business Coordination', 'Operations & Supply Chain', 'Data & Reporting', 'Other'];
const inactive = new Set(['Accepted', 'Rejected', 'Withdrawn', 'Archived']);
const $ = id => document.getElementById(id);
const form = $('form');
const fields = [...form.querySelectorAll('[name]')];
const date = value => value ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : '';
const time = value => value ? new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' }).format(new Date('2000-01-01T' + value + ':00Z')) + ' ET' : '';
let jobs = [];
let editing = null;
let storageOK = true;

function message(id, value) {
  $(id).textContent = value;
  $(id).hidden = !value;
}
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === value;
}
function validate(rows) {
  if (!Array.isArray(rows)) throw Error('Invalid backup format.');
  const seen = new Set();
  return rows.map(row => {
    if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id)) throw Error('Invalid or duplicate application ID.');
    seen.add(row.id);
    const entry = { id: row.id };
    for (const field of fields) {
      const value = row[field.name] ?? '';
      if (typeof value !== 'string' || (field.maxLength > 0 && value.length > field.maxLength) ||
          (value && field.type === 'date' && !validDate(value)) ||
          (value && field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) ||
          (field.tagName === 'SELECT' && ![...field.options].some(option => option.value === value))) {
        throw Error('Check the ' + field.labels[0].textContent.trim() + ' field.');
      }
      entry[field.name] = value.trim();
    }
    if (!entry.company || !entry.position) throw Error('Company and position are required.');
    if (entry.url && !safeUrl(entry.url)) throw Error('Use an HTTP or HTTPS posting link.');
    return entry;
  });
}
function load() {
  return validate(JSON.parse(localStorage.getItem(key) ?? '[]'));
}
function save(change) {
  if (!storageOK) throw Error('Browser storage is unavailable. Your changes could not be saved.');
  const next = validate(change(load()));
  localStorage.setItem(key, JSON.stringify(next));
  jobs = next;
  render();
}
function openEditor(job) {
  form.reset();
  editing = job ?? null;
  if (job) for (const field of fields) field.value = job[field.name];
  $('editorTitle').textContent = job ? 'Edit application' : 'Add application';
  $('archive').hidden = !job || job.status === 'Archived';
  message('formMessage', '');
  $('editor').showModal();
}
function replaceCurrent(current, next) {
  const previous = current.find(job => job.id === editing.id);
  if (!previous || JSON.stringify(previous) !== JSON.stringify(editing)) {
    throw Error('This application changed in another tab. Reopen it before saving.');
  }
  return current.map(job => job.id === next.id ? next : job);
}
function render() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts().filter(part => part.type !== 'literal');
  const parts = Object.fromEntries(today.map(part => [part.type, part.value]));
  const dateKey = [parts.year, parts.month, parts.day].join('-');
  const active = jobs.filter(job => !inactive.has(job.status));
  const scheduled = active.filter(job => job.status === 'Interview Scheduled');
  $('total').textContent = jobs.length;
  $('active').textContent = active.length;
  $('scheduled').textContent = scheduled.length;
  $('due').textContent = active.filter(job => job.followUp && job.followUp <= dateKey).length;
  $('tracks').replaceChildren();
  for (const track of tracks) {
    const count = jobs.filter(job => job.track === track && job.status !== 'Archived').length;
    const row = element('div', '', 'bar');
    const label = element('small', track + ' · ' + count);
    const bar = element('progress');
    bar.max = Math.max(1, jobs.filter(job => job.status !== 'Archived').length);
    bar.value = count;
    bar.setAttribute('aria-label', track);
    row.append(label, bar);
    $('tracks').append(row);
  }
  const upcoming = scheduled.filter(job => job.interview >= dateKey).sort((a,b) => (a.interview+a.time).localeCompare(b.interview+b.time));
  $('upcoming').replaceChildren(...(upcoming.length ? upcoming.map(job => {
    const row = element('div', '', 'job');
    row.append(element('h3', job.company), element('p', [date(job.interview), time(job.time), job.position].filter(Boolean).join(' · ')));
    return row;
  }) : [element('p', 'No upcoming interviews.', 'empty')]));
  const query = $('search').value.trim().toLowerCase();
  const status = $('statusFilter').value;
  const track = $('trackFilter').value;
  const matching = jobs.filter(job =>
    (status ? job.status === status : job.status !== 'Archived') &&
    (!track || job.track === track) &&
    [job.company, job.position, job.location, job.notes].join(' ').toLowerCase().includes(query)
  );
  $('count').textContent = '(' + matching.length + ')';
  $('results').replaceChildren();
  if (!matching.length) $('results').append(element('p', jobs.length ? 'No applications match these filters.' : 'Add your first application when you’re ready.', 'empty'));
  for (const job of matching) {
    const item = element('article', '', 'job');
    const row = element('div', '', 'toolbar');
    const title = element('div');
    title.append(element('h3', job.position), element('p', [job.company, job.location, job.arrangement, job.pay].filter(Boolean).join(' · ')));
    const edit = element('button', 'Edit');
    edit.setAttribute('aria-label', 'Edit ' + job.company + ' ' + job.position);
    edit.onclick = () => openEditor(job);
    row.append(title, edit);
    const statusLine = element('p');
    const badge = element('span', job.status, 'pill');
    badge.dataset.status = job.status;
    statusLine.append(badge, '  ' + job.track);
    item.append(row, statusLine);
    const details = [
      job.applied && 'Applied ' + date(job.applied),
      [job.interaction, date(job.interactionDate)].filter(Boolean).join(' '),
      job.interview && ['Interview', date(job.interview), time(job.time)].filter(Boolean).join(' '),
      job.followUp && 'Follow-up ' + date(job.followUp)
    ].filter(Boolean);
    if (details.length) item.append(element('p', details.join(' · ')));
    if (job.notes) item.append(element('p', job.notes, 'notes'));
    if (job.url) {
      const link = element('a', 'Posting');
      link.href = safeUrl(job.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      item.append(link);
    }
    $('results').append(item);
  }
}

for (const [list, ids] of [[statuses, [form.elements.status, $('statusFilter')]], [tracks, [form.elements.track, $('trackFilter')]]]) {
  for (const select of ids) for (const value of list) select.add(new Option(value, value));
}
try { jobs = load(); } catch {
  storageOK = false;
  message('message', 'Saved entries could not be read. Browser storage was left intact.');
}
$('add').onclick = () => openEditor();
$('cancel').onclick = () => $('editor').close();
form.onsubmit = event => {
  event.preventDefault();
  try {
    const job = { id: editing?.id ?? crypto.randomUUID(), ...Object.fromEntries(new FormData(form)) };
    save(current => editing ? replaceCurrent(current, job) : [job, ...current]);
    $('editor').close();
    if (editing) {
      $('search').value = '';
      $('statusFilter').value = job.status === 'Archived' ? 'Archived' : '';
      $('trackFilter').value = '';
      render();
    }
    message('message', 'Application saved.');
  } catch (error) { message('formMessage', error.message); }
};
$('archive').onclick = () => {
  try {
    save(current => replaceCurrent(current, { ...editing, status: 'Archived' }));
    $('editor').close();
    message('message', 'Application archived. Use the Archived filter to find it.');
  } catch (error) { message('formMessage', error.message); }
};
for (const id of ['search','statusFilter','trackFilter']) $(id).addEventListener('input', render);
$('export').onclick = () => {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, jobs: load() }, null, 2)], { type: 'application/json' }));
    const link = element('a');
    link.href = url;
    link.download = 'job-search-backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { message('message', 'Backup could not be exported.'); }
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const file = $('file').files[0];
    if (!file) return;
    if (file.size > 5_000_000) throw Error('Choose a backup smaller than 5 MB.');
    const backup = JSON.parse(await file.text());
    if (backup.version !== 1) throw Error('Choose a version 1 tracker backup.');
    const imported = validate(backup.jobs);
    save(current => {
      const merged = new Map(current.map(job => [job.id, job]));
      for (const job of imported) {
        const existing = merged.get(job.id);
        if (existing && JSON.stringify(existing) !== JSON.stringify(job)) {
          throw Error('A matching application has different edits on this device. Keep both backups and resolve the edit before importing.');
        }
        merged.set(job.id, job);
      }
      return [...merged.values()];
    });
    message('message', 'Backup imported.');
  } catch (error) { message('message', 'Import failed. ' + error.message); }
  finally { $('file').value = ''; }
};
function theme(value) {
  document.documentElement.dataset.theme = value;
  $('theme').textContent = value === 'light' ? 'Dark mode' : 'Light mode';
}
try { theme(localStorage.getItem(key + '-theme') ?? 'dark'); } catch { theme('dark'); }
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  theme(next);
  try { localStorage.setItem(key + '-theme', next); } catch {}
};
window.addEventListener('storage', event => {
  if (event.key !== key && event.key !== null) return;
  try { jobs = load(); render(); }
  catch { message('message', 'The latest browser storage could not be read.'); }
});
render();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline setup failed', error));
