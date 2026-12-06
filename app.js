import { connectCloud } from './cloud.js?v=6';
'use strict';

const key = 'career-search-tracker-v1';
const statuses = ['Applied', 'Interviewing', 'Offer', 'Closed'];
const tracks = ['Project & Business Coordination', 'Operations & Supply Chain', 'Data & Reporting', 'Other'];
const outcomes = ['Accepted', 'Rejected', 'Withdrawn'];
const kinds = ['Interview', 'Follow-up', 'Other'];
const prepSteps = {
  posting: 'Review the posting and research the company',
  examples: 'Prepare relevant experience examples',
  questions: 'Draft questions for the interviewer',
  notes: 'Capture post-interview notes'
};
let view = 'Active';
const $ = id => document.getElementById(id);
const form = $('form');
const fields = [...form.querySelectorAll('[name]')];
const date = value => value ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : '';
const time = value => value ? new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' }).format(new Date('2000-01-01T' + value + ':00Z')) + ' ET' : '';
let jobs = [];
let editing = null;
let cloud;
let user = null;
let stopSync;
let syncReady = false;
let saving = false;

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
function validateEvent(event) {
  if (!event || typeof event.id !== 'string' || !event.id ||
      !kinds.includes(event.kind) || (event.date && !validDate(event.date)) ||
      (event.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time))) throw Error('Check the activity date and time.');
  return {
    id: event.id, kind: event.kind, date: event.date || '', time: event.time || '',
    round: String(event.round || '').slice(0,160), contact: String(event.contact || '').slice(0,160),
    location: String(event.location || '').slice(0,2000), notes: String(event.notes || '').slice(0,4000),
    done: event.done === true,
    ...(event.kind === 'Interview' ? {
      prep: Object.keys(prepSteps).filter(step => Array.isArray(event.prep) && event.prep.includes(step))
    } : {})
  };
}
function migrate(row) {
  const legacy = row.status;
  const status = ['Interview Scheduled', 'Interviewed'].includes(legacy) ? 'Interviewing'
    : outcomes.includes(legacy) ? 'Closed' : legacy === 'Archived' ? 'Applied' : legacy;
  const events = [];
  if (row.interview) events.push({id: 'legacy-interview', kind:'Interview', date:row.interview, time:row.time, done:legacy === 'Interviewed'});
  if (row.interaction || row.interactionDate) events.push({id:'legacy-interaction', kind:'Other', date:row.interactionDate, notes:row.interaction, done:true});
  if (row.followUp) events.push({id:'legacy-followup', kind:'Follow-up', date:row.followUp});
  return { ...row, status, archived:legacy === 'Archived', outcome:outcomes.includes(legacy) ? legacy : '', events };
}
function validate(rows) {
  if (!Array.isArray(rows)) throw Error('Invalid backup format.');
  const seen = new Set();
  return rows.map(raw => {
    if (!raw || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) throw Error('Invalid or duplicate application ID.');
    seen.add(raw.id);
    const row = Object.hasOwn(raw, 'events') ? raw : migrate(raw);
    const entry = { id: row.id };
    for (const field of fields) {
      const value = row[field.name] ?? '';
      if (typeof value !== 'string' || (field.maxLength > 0 && value.length > field.maxLength) ||
          (value && field.type === 'date' && !validDate(value)) ||
          (field.tagName === 'SELECT' && ![...field.options].some(option => option.value === value))) {
        throw Error('Check the ' + field.labels[0].textContent.trim() + ' field.');
      }
      entry[field.name] = value.trim();
    }
    if (!entry.company || !entry.position) throw Error('Company and position are required.');
    if (entry.url && !safeUrl(entry.url)) throw Error('Use an HTTP or HTTPS posting link.');
    if (entry.status !== 'Closed') entry.outcome = '';
    if (!Array.isArray(row.events)) throw Error('Invalid activity history.');
    entry.events = row.events.map(validateEvent);
    if (new Set(entry.events.map(event => event.id)).size !== entry.events.length) throw Error('Duplicate activity ID.');
    entry.archived = row.archived === true;
    return entry;
  });
}
function load() {
  if (!syncReady) throw Error('Connect to the tracker before continuing.');
  return jobs;
}
async function save(change) {
  if (saving) throw Error('A save is still in progress.');
  const current = load();
  const owner = user;
  const next = validate(change(current));
  const previousById = new Map(current.map(job => [job.id, job]));
  const updates = next.map(record => ({record,previous:previousById.get(record.id)}))
    .filter(({record,previous}) => !sameRecord(record,previous));
  if (!updates.length) return;
  if (updates.length > 500) throw Error('Import up to 500 changed records at a time.');
  saving = true;
  try {
    await cloud.commit(owner, updates, (record, previous) =>
      sameRecord(record ? validate([record])[0] : undefined, previous));
    if (owner !== user) throw Error('Your sign-in changed. Sign in to check the saved record.');
    const merged = new Map(jobs.map(job => [job.id,job]));
    for (const {record,previous} of updates) {
      if (sameRecord(merged.get(record.id),previous)) merged.set(record.id,record);
    }
    jobs = [...merged.values()];
    render();
  } finally {
    saving = false;
  }
}
function button(title, action, label) {
  const node = element('button', title);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.onclick = action;
  return node;
}
function update(job, transform) {
  return save(current => {
    const previous = current.find(entry => entry.id === job.id);
    if (!previous || JSON.stringify(previous) !== JSON.stringify(job)) throw Error('This application changed. Reopen it before saving.');
    return current.map(entry => entry.id === job.id ? transform(entry) : entry);
  });
}
async function tryAction(action, errorTarget = 'message') {
  try { message(errorTarget, ''); await action(); }
  catch (error) { message(errorTarget, error.message); }
}
function todayET() {
  const parts = new Intl.DateTimeFormat('en', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts();
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return [values.year, values.month, values.day].join('-');
}
const eventOrder = (a,b) => (a.date + a.time).localeCompare(b.date + b.time);
function pending(job) {
  if (job.archived || job.status === 'Closed') return [];
  return job.events.filter(event => !event.done && event.date &&
    ['Follow-up', 'Interview'].includes(event.kind)).sort(eventOrder);
}
function showView(next) {
  view = next;
  $('statusFilter').value = '';
  render();
}
function render() {
  const today = todayET();
  const active = jobs.filter(job => !job.archived && job.status !== 'Closed');
  $('active').textContent = active.length;
  $('interviewing').textContent = active.filter(job => job.status === 'Interviewing').length;
  $('offers').textContent = active.filter(job => job.status === 'Offer').length;
  const eventsByJob = new Map(jobs.map(job => [job.id, pending(job)]));
  const queue = active.flatMap(job => eventsByJob.get(job.id).map(event => ({job,event})))
    .filter(({event}) => event.kind === 'Interview' || event.date <= today).sort((a,b) => eventOrder(a.event,b.event));
  $('queue').replaceChildren(...queue.map(({job,event}) => {
    const node = element('div', '', 'task');
    node.dataset.overdue = String(event.date < today);
    node.append(element('strong', event.round || event.kind),
      element('small', job.company + ' · ' + [event.date < today ? 'Overdue' : '', date(event.date), time(event.time)].filter(Boolean).join(' · '), 'task-date'));
    const actions = element('div', '', 'tools');
    if (event.kind === 'Follow-up' || event.date < today) {
      actions.append(button('Done', () => tryAction(async () => {
        await update(job, entry => ({...entry, events:entry.events.map(item => item.id === event.id ? {...item, done:true} : item)}));
        message('message', event.kind + ' completed.');
      })), button('Reschedule', () => openActivity(job, event.kind, event)));
    }
    else actions.append(button('Open', () => openActivity(job, event.kind, event)));
    node.append(actions);
    return node;
  }));
  if (!queue.length) $('queue').append(element('p', 'No follow-ups due or interviews to review.', 'empty'));
  const visible = jobs.filter(job => !job.archived);
  $('tracks').replaceChildren(...tracks.map(track => {
    const row = element('div', '', 'bar');
    const count = visible.filter(job => job.track === track).length;
    const legend = element('div', '', 'toolbar');
    legend.append(element('small', track), element('small', String(count)));
    const bar = element('progress');
    bar.max = Math.max(1, visible.length);
    bar.value = count;
    bar.setAttribute('aria-label', track);
    row.append(legend, bar);
    return row;
  }));
  for (const tab of $('views').children) tab.setAttribute('aria-pressed', String(tab.textContent === view));

  const query = $('search').value.trim().toLowerCase();
  const status = $('statusFilter').value;
  const track = $('trackFilter').value;
  const matching = jobs.filter(job => (view === 'Archived' ? job.archived : !job.archived &&
    (view === 'All' || (view === 'Closed') === (job.status === 'Closed'))) &&
    (!status || job.status === status) && (!track || job.track === track) &&
    [job.company,job.position,job.location,job.notes].join(' ').toLowerCase().includes(query));
  const sort = $('sort').value;
  const nextKey = job => { const next = eventsByJob.get(job.id)[0]; return next ? next.date + next.time : '9999'; };
  matching.sort((a,b) => (sort === 'next' ? nextKey(a).localeCompare(nextKey(b))
    : sort === 'newest' ? b.applied.localeCompare(a.applied) : 0) || a.company.localeCompare(b.company));
  $('count').textContent = '· ' + matching.length;
  $('results').replaceChildren();
  if (!matching.length) {
    $('results').append(element('p', jobs.length ? 'No applications in this view.' : 'Add your first application when you’re ready.', 'empty'));
    return;
  }
  const header = element('div', '', 'table-label');
  for (const value of ['Company / role','Stage','Next action']) header.append(element('span', value));
  $('results').append(header, ...matching.map(job => renderJob(job, eventsByJob.get(job.id)[0])));
}
function renderJob(job, next) {
  const item = element('article', '', 'job');
  const row = element('div', '', 'job-main');
  const title = element('div', '', 'identity');
  title.append(element('h3', job.company), element('small', job.position));
  const stage = element('div', '', 'stage');
  stage.dataset.stage = job.status;
  const select = element('select');
  select.setAttribute('aria-label', 'Stage for ' + job.company + ' ' + job.position);
  for (const status of statuses) select.add(new Option(status,status));
  select.value = job.status;
  select.disabled = job.archived;
  select.onchange = () => {
    const requested = select.value;
    select.value = job.status;
    if (requested === 'Closed') return openEditor(job, requested);
    tryAction(async () => {
      await update(job, entry => ({...entry,status:requested}));
      message('message', 'Stage updated.');
    });
  };
  stage.append(select);
  if (job.outcome) stage.append(element('small', job.outcome));
  const action = element('div', '', 'next');
  if (next) action.append(element('small', [next.kind,date(next.date),time(next.time)].filter(Boolean).join(' · ')));
  else action.append(element('small', '—'));
  row.append(title, stage, action);
  const actions = element('div', '', 'row-actions');
  actions.append(button('Details', () => openEditor(job), 'Details for ' + job.company + ' ' + job.position));
  if (!job.archived && job.status !== 'Closed') actions.append(button('+ Interview', () => openActivity(job,'Interview')), button('+ Follow-up', () => openActivity(job,'Follow-up')));
  item.append(row, actions);
  return item;
}
function setOutcome() {
  const closed = form.elements.status.value === 'Closed';
  $('outcomeLabel').hidden = !closed;
  form.elements.outcome.required = closed && (!editing || editing.status !== 'Closed' || !!editing.outcome);
}
function openEditor(job, requested) {
  form.reset();
  editing = job ?? null;
  if (job) for (const field of fields) field.value = job[field.name];
  if (requested) form.elements.status.value = requested;
  $('editorTitle').textContent = job ? 'Application details' : 'Add application';
  $('more').open = false;
  const link = safeUrl(job?.url);
  $('posting').href = link;
  $('posting').hidden = !link;
  $('history').hidden = !job;
  $('archive').hidden = !job;
  $('archive').textContent = job?.archived ? 'Restore' : 'Archive';
  $('log').hidden = !!job?.archived;
  setOutcome();
  renderTimeline();
  message('formMessage', '');
  $('editor').showModal();
}
function renderTimeline() {
  const events = [...(editing?.events ?? [])].sort((a,b) => eventOrder(b,a));
  $('timeline').replaceChildren(...events.map(event => {
    const row = element('div', '', 'event');
    const line = element('div', '', 'toolbar');
    line.append(element('strong', event.round || event.kind));
    const controls = element('div', '', 'tools');
    if (!editing.archived) controls.append(button('Edit', () => openActivity(editing,event.kind,event)));
    if (event.kind === 'Interview' && event.date) {
      controls.append(button('Download calendar event', () => tryAction(() => downloadInterview(editing,event), 'formMessage')));
    }
    line.append(controls);
    row.append(line, element('small',[date(event.date),time(event.time),event.kind !== 'Other' ? (event.done ? 'Completed' : 'Scheduled') : '',event.contact].filter(Boolean).join(' · ')));
    if (event.location) {
      if (safeUrl(event.location)) {
        const link = element('a', 'Meeting link');
        link.href = safeUrl(event.location); link.target = '_blank'; link.rel = 'noopener noreferrer';
        row.append(link);
      } else row.append(element('small',event.location));
    }
    if (event.notes) row.append(element('p',event.notes));
    return row;
  }));
  if (!events.length) $('timeline').append(element('p','No activity logged yet.','empty'));
}

const easternCalendarTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const compactUtc = date => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
const calendarText = value => value.replaceAll('\\', '\\\\').replace(/\r\n?|\n/g, '\\n')
  .replaceAll(',', '\\,').replaceAll(';', '\\;');
function foldCalendarLine(line) {
  let remaining = 75;
  const encoder = new TextEncoder();
  let folded = '';
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (size > remaining) {
      folded += '\r\n ';
      remaining = 74;
    }
    folded += character;
    remaining -= size;
  }
  return folded;
}
function downloadInterview(job, event) {
  let start = 'DTSTART;VALUE=DATE:' + event.date.replaceAll('-', '');
  if (event.time) {
    const local = event.date + ' ' + event.time;
    const wallTime = Date.parse(event.date + 'T' + event.time + ':00Z');
    const instant = [4, 5].map(offset => new Date(wallTime + offset * 3_600_000))
      .find(candidate => easternCalendarTime.format(candidate) === local);
    if (!instant) throw Error('Choose a valid Eastern Time for this interview before downloading.');
    start = 'DTSTART:' + compactUtc(instant);
  }
  const uid = encodeURIComponent(job.id) + ':' + encodeURIComponent(event.id) + '@job-search-tracker';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Job Search Tracker//Interviews//EN',
    'BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + compactUtc(new Date()), start,
    'SUMMARY:' + calendarText(job.company + ' — ' + job.position + ' interview'),
    ...(event.location ? ['LOCATION:' + calendarText(event.location)] : []),
    'END:VEVENT', 'END:VCALENDAR'];
  const url = URL.createObjectURL(new Blob([lines.map(foldCalendarLine).join('\r\n') + '\r\n'],
    {type: 'text/calendar;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = 'interview.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const activityForm = $('activityForm');
let activityTarget = null;
function activityFields() {
  const interview = activityForm.elements.kind.value === 'Interview';
  for (const id of ['timeLabel','roundLabel','contactLabel','locationLabel']) $(id).hidden = !interview;
  $('prepChecklist').hidden = !interview;
  $('calendar').hidden = !interview || !activityTarget?.event?.date;
  $('completedLabel').hidden = activityForm.elements.kind.value === 'Other';
}
function openActivity(job, kind, event) {
  activityTarget = {job,event};
  activityForm.reset();
  activityForm.elements.kind.value = kind;
  activityForm.elements.kind.disabled = !!event;
  activityForm.elements.date.value = event?.date || todayET();
  for (const field of ['time','round','contact','location','notes']) activityForm.elements[field].value = event?.[field] || '';
  activityForm.elements.done.checked = event?.done ?? false;
  for (const input of $('prepChecklist').querySelectorAll('input')) {
    input.checked = event?.prep?.includes(input.value) ?? false;
  }
  $('activityTitle').textContent = event ? 'Edit activity' : kind === 'Other' ? 'Log activity' : 'Add ' + kind.toLowerCase();
  activityFields();
  message('activityMessage', '');
  $('activity').showModal();
}
for (const [step, title] of Object.entries(prepSteps)) {
  const label = element('label');
  const input = element('input');
  input.type = 'checkbox';
  input.name = 'prep';
  input.value = step;
  label.append(input, document.createTextNode(title));
  $('prepChecklist').append(label);
}
$('calendar').onclick = () => tryAction(async () => {
  const {job, event} = activityTarget;
  downloadInterview(job, event);
}, 'activityMessage');
activityForm.elements.kind.onchange = activityFields;
activityForm.onsubmit = e => {
  e.preventDefault();
  tryAction(async () => {
    const {job,event} = activityTarget;
    const kind = activityForm.elements.kind.value;
    const data = Object.fromEntries(new FormData(activityForm));
    const activity = validateEvent({id:event?.id ?? crypto.randomUUID(), kind, date:data.date, notes:data.notes,
      ...(kind === 'Interview' ? {time:data.time,round:data.round,contact:data.contact,location:data.location,prep:new FormData(activityForm).getAll('prep')} : {}),
      done:kind === 'Other' || Boolean(data.done)});
    await update(job, entry => ({
      ...entry,
      status:kind === 'Interview' && entry.status === 'Applied' ? 'Interviewing' : entry.status,
      events:event ? entry.events.map(item => item.id === event.id ? activity : item) : [...entry.events,activity]
    }));
    $('activity').close();
    if ($('editor').open) {
      editing = jobs.find(entry => entry.id === job.id);
      if (form.elements.status.value === job.status) form.elements.status.value = editing.status;
      setOutcome();
      renderTimeline();
    }
    message('message', 'Activity saved.');
  },'activityMessage');
};
for (const [list, inputs] of [[statuses,[form.elements.status,$('statusFilter')]],
  [['',...tracks],[form.elements.track]], [tracks,[$('trackFilter')]], [outcomes,[form.elements.outcome]]]) {
  for (const select of inputs) for (const value of list) select.add(new Option(value || 'Choose track',value));
}
for (const name of ['Active','Closed','All','Archived']) $('views').append(button(name, () => showView(name)));
$('add').onclick = () => openEditor();
$('cancel').onclick = () => $('editor').close();
$('log').onclick = () => openActivity(editing,'Other');
for (const close of document.querySelectorAll('[data-close]')) close.onclick = () => $(close.dataset.close).close();
form.elements.status.onchange = setOutcome;
form.onsubmit = e => {
  e.preventDefault();
  tryAction(async () => {
    const data = Object.fromEntries(new FormData(form));
    if (editing) await update(editing, entry => ({...entry,...data}));
    else await save(current => [{...data,id:crypto.randomUUID(),events:[],archived:false},...current]);
    $('editor').close();
    if (view !== 'All' && view !== 'Archived') showView(data.status === 'Closed' ? 'Closed' : 'Active');
    message('message','Application saved.');
  },'formMessage');
};
$('archive').onclick = () => tryAction(async () => {
  const archived = !editing.archived;
  await update(editing, entry => ({...entry,archived}));
  $('editor').close();
  message('message', archived ? 'Application archived.' : 'Application restored.');
},'formMessage');
for (const id of ['search','statusFilter','trackFilter','sort']) $(id).addEventListener('input',render);
$('data').onclick = () => { message('dataMessage',''); $('dataDialog').showModal(); };
$('showArchived').onclick = () => { $('dataDialog').close(); showView('Archived'); $('applicationsHeading').focus(); };
$('export').onclick = () => {
  try {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 3, jobs: load() }, null, 2)], { type: 'application/json' }));
    const link = element('a');
    link.href = url;
    link.download = 'job-search-backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { message('dataMessage', 'Backup could not be exported.'); }
};
$('import').onclick = () => $('file').click();
let backupReview = null;
const sameRecord = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const backupFieldNames = {
  company: 'Company', position: 'Position', status: 'Stage', outcome: 'Outcome',
  applied: 'Application date', track: 'Track', location: 'Location',
  arrangement: 'Work arrangement', pay: 'Compensation', url: 'Posting link', notes: 'Notes',
  events: 'Activity history', archived: 'Archived'
};
function backupValue(field, value) {
  if (field === 'archived') return value ? 'Yes' : 'No';
  if (field !== 'events') return value || '—';
  return value.map(event => [
    [event.kind, event.round, event.date, time(event.time), event.done ? 'Completed' : 'Open'].filter(Boolean).join(' · '),
    event.contact, event.location, event.notes,
    event.prep?.length ? 'Checklist: ' + event.prep.map(step => prepSteps[step]).join('; ') : ''
  ].filter(Boolean).join('\n')).join('\n\n') || 'No activity';
}
function reviewBackup(imported, conflicts) {
  backupReview = {imported, conflicts};
  $('backupConflicts').replaceChildren();
  for (const [id, {existing, incoming}] of conflicts) {
    const group = element('fieldset', '', 'backup-conflict');
    group.append(element('legend', existing.company + ' — ' + existing.position));
    const list = element('dl');
    for (const [field, label] of Object.entries(backupFieldNames)) {
      if (sameRecord(existing[field], incoming[field])) continue;
      list.append(element('dt', label),
        element('dd', 'Synced tracker: ' + backupValue(field, existing[field])),
        element('dd', 'Backup: ' + backupValue(field, incoming[field])));
    }
    const label = element('label', 'Version to keep');
    const select = element('select');
    select.required = true;
    select.name = id;
    select.add(new Option('Choose a version', ''));
    select.add(new Option('Keep the synced version', 'device'));
    select.add(new Option('Use the backup version', 'backup'));
    label.append(select);
    group.append(list, label);
    $('backupConflicts').append(group);
  }
  message('backupReviewMessage', '');
  $('backupReview').showModal();
}
async function mergeBackup(imported, conflicts = new Map(), choices = new Map()) {
  await save(current => {
    const merged = new Map(current.map(job => [job.id, job]));
    for (const job of imported) {
      const existing = merged.get(job.id);
      const reviewed = conflicts.get(job.id);
      if (reviewed ? !sameRecord(existing, reviewed.existing) : existing && !sameRecord(existing, job)) {
        throw Error('An application changed during import. Reopen the backup to review the latest version.');
      }
      if (choices.get(job.id) !== 'device') merged.set(job.id, job);
    }
    return [...merged.values()];
  });
  message('dataMessage', 'Backup imported.');
}
$('backupReviewForm').onsubmit = event => {
  event.preventDefault();
  tryAction(async () => {
    const {imported, conflicts} = backupReview;
    const choices = new Map(new FormData($('backupReviewForm')));
    await mergeBackup(imported, conflicts, choices);
    $('backupReview').close();
  }, 'backupReviewMessage');
};
$('backupReview').onclose = () => {
  backupReview = null;
  $('backupConflicts').replaceChildren();
};
$('file').onchange = async () => {
  try {
    const file = $('file').files[0];
    if (!file) return;
    if (file.size > 5_000_000) throw Error('Choose a backup smaller than 5 MB.');
    const backup = JSON.parse(await file.text());
    if (![1, 2, 3].includes(backup.version)) throw Error('Choose a supported tracker backup.');
    const imported = validate(backup.jobs);
    const current = new Map(load().map(job => [job.id, job]));
    const conflicts = new Map();
    for (const incoming of imported) {
      const existing = current.get(incoming.id);
      if (existing && !sameRecord(existing, incoming)) conflicts.set(incoming.id, {existing, incoming});
    }
    if (conflicts.size) reviewBackup(imported, conflicts);
    else await mergeBackup(imported);
  } catch (error) { message('dataMessage', 'Import failed. ' + error.message); }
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
render();
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline setup failed', error));

const csvColumns = {
  company:['Company','Employer'], position:['Position','Role','Job Title','Title'],
  status:['Stage','Status'], outcome:['Outcome'], applied:['Application Date','Date Applied','Applied'],
  track:['Track','Career Track'], location:['Location'], arrangement:['Work Arrangement'],
  pay:['Compensation','Salary','Pay'], url:['Posting Link','URL','Job URL'], notes:['Notes'],
  interview:['Interview Date'], time:['Interview Time'], followUp:['Next Follow-up','Follow-up','Follow-up Date']
};
let csvData = [];
let reviewed = [];
function parseCsv(text) {
  const rows = [];
  let row = [], value = '', state = 'start';
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (state === 'quoted') {
      if (char === undefined) throw Error('A quoted field is incomplete.');
      if (char === '"' && text[i+1] === '"') { value += '"'; i++; }
      else if (char === '"') state = 'closed';
      else value += char;
    } else if (char === ',' || char === '\n' || char === '\r' || char === undefined) {
      row.push(value);
      value = ''; state = 'start';
      if (char !== ',') {
        if (row.some(cell => cell.trim())) rows.push(row);
        row = [];
        if (char === '\r' && text[i+1] === '\n') i++;
      }
    } else if (char === '"' && state === 'start') state = 'quoted';
    else {
      if (char === '"' || state === 'closed') throw Error('Check quotation marks in the CSV.');
      value += char; state = 'plain';
    }
  }
  if (rows.length < 2) throw Error('Choose a CSV with headers and at least one application.');
  if (rows.length > 1001 || rows[0].length > 100) throw Error('Use up to 1,000 rows and 100 columns per import.');
  if (rows.slice(1).some(row => row.length > rows[0].length)) throw Error('A row has more cells than the header.');
  return rows;
}
const normalized = value => value.trim().toLowerCase();
function csvDate(value) {
  if (!value) return '';
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  return match ? [match[3],match[1].padStart(2,'0'),match[2].padStart(2,'0')].join('-') : value;
}
function duplicates(job, records) {
  const sameCompany = records.filter(record => normalized(record.company) === normalized(job.company));
  if (job.url && records.some(record => safeUrl(record.url) === safeUrl(job.url))) return 'Possible duplicate · posting link';
  if (sameCompany.some(record => normalized(record.position) === normalized(job.position))) return 'Possible duplicate · company and position';
  return sameCompany.length ? 'Same company · review position' : '';
}
function resetReview() {
  reviewed = [];
  $('csvRows').replaceChildren();
  $('commitCsv').disabled = true;
}
$('csv').onclick = () => $('csvFile').click();
$('csvFile').onchange = async () => {
  try {
    const file = $('csvFile').files[0];
    if (!file) return;
    if (file.size > 5_000_000) throw Error('Choose a CSV smaller than 5 MB.');
    csvData = parseCsv((await file.text()).replace(/^\uFEFF/,''));
    const headers = csvData[0];
    $('mapping').replaceChildren(...Object.entries(csvColumns).map(([key,labels]) => {
      const label = element('label',labels[0]);
      const select = element('select');
      select.name = key;
      select.add(new Option('Skip column',''));
      headers.forEach((header,i) => select.add(new Option(header || 'Column ' + (i+1),String(i))));
      const match = headers.findIndex(header => labels.some(alias => normalized(header) === normalized(alias)));
      select.value = match >= 0 ? String(match) : '';
      label.append(select);
      return label;
    }));
    resetReview();
    message('csvMessage','');
    $('dataDialog').close();
    $('csvDialog').showModal();
  } catch (error) { message('dataMessage',error.message); }
  finally { $('csvFile').value = ''; }
};
$('mapping').onchange = resetReview;
$('previewCsv').onclick = () => tryAction(async () => {
  resetReview();
  const columns = Object.fromEntries(new FormData($('csvForm')));
  if (columns.company === '' || columns.position === '') throw Error('Match the Company and Position columns.');
  const prior = load();
  for (const [i,row] of csvData.slice(1).entries()) {
    const raw = Object.fromEntries(Object.keys(csvColumns).map(key => [key,row[columns[key]]?.trim() ?? '']));
    const input = {...raw,id:crypto.randomUUID(),status:raw.status || 'Applied',
      applied:csvDate(raw.applied),interview:csvDate(raw.interview),followUp:csvDate(raw.followUp)};
    const status = [...statuses,'Interview Scheduled','Interviewed',...outcomes,'Archived'].find(value => normalized(value) === normalized(input.status));
    input.status = status || input.status;
    let job, issue;
    try {
      if (input.time && !input.interview) throw Error('Interview time needs an interview date.');
      const migrated = migrate(input);
      if (input.outcome) migrated.outcome = input.outcome;
      job = validate([migrated])[0];
      issue = duplicates(job, prior);
      prior.push(job);
    } catch (error) { issue = error.message; }
    const label = element('label','','import-row');
    const check = element('input');
    check.type = 'checkbox';
    check.disabled = !job;
    check.checked = !!job && !issue;
    check.onchange = () => { $('commitCsv').disabled = !reviewed.some(item => item.check.checked); };
    const summary = element('span');
    summary.append(element('strong','Row ' + (i+2) + ' · ' + [input.company,input.position].filter(Boolean).join(' · ')),
      element('small', [issue || 'New', job && !job.applied ? 'No application date' : ''].filter(Boolean).join(' · ')));
    label.append(check,summary);
    $('csvRows').append(label);
    reviewed.push({check,job,issue});
  }
  $('commitCsv').disabled = !reviewed.some(item => item.check.checked);
},'csvMessage');
$('csvForm').onsubmit = e => {
  e.preventDefault();
  tryAction(async () => {
    const selected = reviewed.filter(item => item.check.checked && item.job);
    if (!selected.length) return;
    await save(current => {
      const merged = [...current];
      for (const {job,issue} of selected) {
        const match = duplicates(job,merged);
        if (match && match !== issue) throw Error('A possible match changed since preview. Review the CSV again.');
        merged.push(job);
      }
      return merged;
    });
    $('csvDialog').close();
    resetReview();
    showView('All');
    message('message',selected.length + ' application(s) imported.');
  },'csvMessage');
};

function showAccount(connected, status) {
  $('trackerWorkspace').hidden = !connected;
  $('data').hidden = !connected;
  $('signInTools').hidden = !!user;
  $('signOut').hidden = !user;
  message('syncStatus', status);
}
function observeAccount(nextUser) {
  stopSync?.();
  user = nextUser;
  syncReady = false;
  jobs = [];
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  editing = null;
  activityTarget = null;
  resetReview();
  render();
  showAccount(false, user ? 'Connecting to your tracker…' : 'Sign in with Google to open your tracker.');
  if (!user) { prepareSignIn(); return; }
  stopSync = cloud.watch(user, (records, fromCache) => {
    if (nextUser !== user || (fromCache && !syncReady)) return;
    try {
      jobs = validate(records);
      syncReady = true;
      render();
      showAccount(true, fromCache ? 'Offline. Reconnect to save changes.' : 'Synced across devices');
    } catch {
      syncReady = false;
      showAccount(false, 'The saved records could not be read.');
    }
  }, error => {
    if (nextUser !== user) return;
    syncReady = false;
    showAccount(false, error.code === 'permission-denied'
      ? 'This Google account cannot access the tracker. Sign out and use the account that owns it.'
      : 'Could not connect to the tracker. Reload to try again.');
  });
}
async function startSync() {
  try {
    cloud = await connectCloud();
    cloud.observeUser(observeAccount);
  } catch {
    message('syncStatus', 'Could not load Google sign-in. Check your connection and reload.');
  }
}
async function prepareSignIn() {
  $('signIn').disabled = true;
  $('rememberDevice').disabled = true;
  try {
    // Complete storage setup before the click so the popup can use the tap gesture.
    await cloud.prepareSignIn($('rememberDevice').checked);
    $('signIn').disabled = false;
  } catch {
    message('syncStatus', 'Sign-in could not access browser storage. Open the tracker in Safari, Chrome, or Edge.');
    $('signInHelp').hidden = false;
  } finally {
    $('rememberDevice').disabled = false;
  }
}
$('rememberDevice').onchange = prepareSignIn;
$('signIn').onclick = async () => {
  $('signIn').disabled = true;
  $('rememberDevice').disabled = true;
  message('syncStatus', 'Opening Google sign-in…');
  const helpTimer = setTimeout(() => {
    if (!user) $('signInHelp').hidden = false;
  }, 3000);
  try {
    await cloud.signIn();
  } catch (error) {
    const blocked = ['auth/popup-blocked', 'auth/web-storage-unsupported',
      'auth/operation-not-supported-in-this-environment'].includes(error.code);
    message('syncStatus', blocked
      ? 'This browser blocked or could not complete the Google sign-in window.'
      : 'Google sign-in did not complete. Try again.');
    $('signInHelp').hidden = false;
  } finally {
    clearTimeout(helpTimer);
    $('signIn').disabled = false;
    $('rememberDevice').disabled = false;
  }
};
$('signOut').onclick = () => tryAction(() => cloud.signOut(), 'syncStatus');
startSync();
