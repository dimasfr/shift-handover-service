// All source and model text is inserted with textContent, never as HTML.
const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

const HEADINGS = { act: 'Act now', pending: 'Pending', fyi: 'For information' };
const STATES = { still_open: 'Still open', newly_resolved: 'Newly resolved', new_tonight: 'New tonight', resolved_earlier: 'Resolved earlier' };

let retryAction = loadSample;

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const detail = body?.issues?.map((i) => `${i.path}: ${i.message}`).join('; ') || body?.error || 'unreadable response';
    throw new Error(`${response.status} ${detail}${body?.requestId ? ` (request ${body.requestId})` : ''}`);
  }
  return body;
}

async function run(message, action) {
  retryAction = () => run(message, action);
  const started = Date.now();
  const tick = () => ($('elapsed').textContent = `${Math.round((Date.now() - started) / 1000)}s`);
  const timer = setInterval(tick, 1000);
  $('status').textContent = message;
  $('status').className = '';
  $('elapsed').textContent = '';
  $('spinner').hidden = false;
  $('retry').hidden = true;
  $('generate').disabled = true;
  try {
    await action();
    $('status').textContent = '';
  } catch (error) {
    $('status').textContent = `Failed: ${error.message}. No handover was produced.`;
    $('status').className = 'error';
    $('retry').hidden = false;
  } finally {
    clearInterval(timer);
    $('elapsed').textContent = '';
    $('spinner').hidden = true;
    $('generate').disabled = false;
  }
}

function loadSample() {
  return run('Loading sample data…', async () => {
    const { hotel, events, proseText } = await fetchJson('/sample');
    $('data').value = JSON.stringify({ hotel, events }, null, 2);
    $('prose').value = proseText;
  });
}

// Dates are plain calendar days, so they are formatted in UTC to avoid shifting by the viewer's zone.
const formatDay = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function renderItem(item, sources) {
  const box = el('article', '', `item ${item.priority}`);
  // Room chips only when every structured entry names its room; a partial list would mislead.
  const events = item.refs.map((id) => sources[id]).filter((s) => s.kind !== 'prose');
  const rooms = events.every((s) => s.room) ? [...new Set(events.map((s) => s.room))] : [];

  const meta = el('div', '', 'meta');
  meta.append(el('span', STATES[item.state], `chip state ${item.state}`));
  for (const room of rooms) meta.append(el('span', `Room ${room}`, 'chip'));
  box.append(meta, el('p', item.text, 'summary'));

  if (item.action) {
    const action = el('p', '', 'action');
    action.append(el('strong', 'Next: '), item.action);
    box.append(action);
  }
  for (const flag of item.flags || []) {
    const line = el('p', '', 'flag');
    line.append(el('strong', `⚠ ${flag.kind.replaceAll('_', ' ')}: `), flag.note);
    box.append(line);
  }

  const evidence = el('details', '', 'evidence');
  evidence.append(el('summary', `${item.refs.length === 1 ? '1 source' : `${item.refs.length} sources`} (${item.refs.join(', ')})`));
  for (const id of item.refs) {
    const s = sources[id];
    const when = s.timestamp || (s.shift ? `shift ending ${s.shift}` : 'night not stated');
    evidence.append(el('div', `${id} · ${when}${s.room ? ` · room ${s.room}` : ''}`, 'muted'), el('pre', s.text));
  }
  box.append(evidence);
  return box;
}

function render({ morningDate, items, sources, warnings }) {
  const out = $('result');
  out.replaceChildren(el('h2', `Morning of ${formatDay(morningDate)}`));
  if (warnings.length) {
    const box = el('div', '', 'warnings');
    const list = el('ul');
    for (const w of warnings) list.append(el('li', w));
    box.append(el('strong', 'Check before relying on this handover'), list);
    out.append(box);
  }
  if (!items.length) return out.append(el('p', 'No items to hand over.', 'muted'));

  const counts = el('nav', '', 'counts');
  const sections = [];
  for (const [priority, heading] of Object.entries(HEADINGS)) {
    const group = items.filter((i) => i.priority === priority);
    const count = el(group.length ? 'a' : 'span', '', `count ${priority}`);
    if (group.length) count.href = `#${priority}`;
    count.append(el('b', String(group.length)), el('span', heading));
    counts.append(count);
    if (!group.length) continue;
    const section = el('section');
    section.id = priority;
    section.append(el('h3', `${heading} (${group.length})`), ...group.map((i) => renderItem(i, sources)));
    sections.push(section);
  }
  out.append(counts, ...sections);
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  run('Generating handover… this can take a minute.', async () => {
    $('result').replaceChildren(); // never leave another morning's handover on screen
    let data;
    try {
      data = JSON.parse($('data').value);
    } catch {
      throw new Error('the input data is not valid JSON');
    }
    render(await fetchJson('/handover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hotel: data.hotel, events: data.events, proseText: $('prose').value, morningDate: $('morning').value }),
    }));
  });
});
$('retry').addEventListener('click', () => retryAction());

loadSample();
