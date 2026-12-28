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
  $('status').textContent = message;
  $('retry').hidden = true;
  $('generate').disabled = true;
  try {
    await action();
    $('status').textContent = '';
  } catch (error) {
    $('status').textContent = `Failed: ${error.message}. No handover was produced.`;
    $('retry').hidden = false;
  } finally {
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

function renderItem(item, sources) {
  const box = el('article', '', `item ${item.priority}`);
  box.append(el('div', STATES[item.state], 'badge'), el('div', item.text));
  if (item.action) box.append(el('div', `Next: ${item.action}`));
  for (const flag of item.flags || []) box.append(el('div', `⚠ ${flag.kind.replaceAll('_', ' ')}: ${flag.note}`, 'flag'));

  const evidence = el('details');
  evidence.append(el('summary', `Source (${item.refs.join(', ')})`));
  for (const id of item.refs) {
    const s = sources[id];
    const when = s.timestamp || (s.shift ? `shift ending ${s.shift}` : 'night not stated');
    evidence.append(el('div', `${id} · ${when}${s.room ? ` · room ${s.room}` : ''}`, 'badge'), el('pre', s.text));
  }
  box.append(evidence);
  return box;
}

function render({ morningDate, items, sources, warnings }) {
  const out = $('result');
  out.replaceChildren(el('h2', `Morning of ${morningDate}`));
  if (warnings.length) {
    const box = el('div', '', 'warnings');
    for (const w of warnings) box.append(el('p', w));
    out.append(box);
  }
  for (const [priority, heading] of Object.entries(HEADINGS)) {
    const group = items.filter((i) => i.priority === priority);
    if (!group.length) continue;
    out.append(el('h3', `${heading} (${group.length})`), ...group.map((i) => renderItem(i, sources)));
  }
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
