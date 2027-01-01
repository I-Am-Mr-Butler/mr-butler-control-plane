(function (root, make) {
  const m = make();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.BoardModel = m;
})(this, function () {
  const MACHINES = ['PC', 'Mac'];
  const GATE_PICKS = ['approve', 'change', 'stop'];
  const GATE_LABELS = { approve: 'Approve', change: 'Change', stop: 'Stop' };
  const GATE_KINDS = ['gate1', 'gate2', 'mock'];
  const STAGES = ['planning', 'queued', 'building', 'in review', 'ready to merge', 'merged, cleaning'];
  const STAGE_TITLES = ['Planning', 'Queued', 'Building', 'Review', 'Ready', 'Merged'];
  const STAGE_NAMES = ['Planning', 'Queued', 'Building', 'Review', 'Ready for your OK to merge', 'Merged'];
  const STALE_MS = 1200000;
  const OUTAGE_GONE_MS = 43200000;
  const OUTAGE_WORDS = {
    busy: 'the computer was too busy',
    'no-answer': 'GitHub did not answer in time',
    'sign-in': 'GitHub wanted a sign-in on that computer',
    'no-connection': 'the computer could not connect to GitHub',
  };
  const OTHER_OUTAGE_WORDS = 'git gave an error, which is in the sync log on that computer';
  const SWITCH_SHOWN_MS = 600000;
  const FABLE_OLD_MS = 1800000;
  const SENT_TO = 'web board';
  const MESSAGE_LIMIT = 2000;
  const TAP_LABELS = { start: 'Start', pause: 'Pause', resume: 'Resume' };
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const plural = (n, one, many) => (n === 1 ? one : many);
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  function minutesSince(iso, nowMs) {
    const at = Date.parse(iso);
    if (!iso || Number.isNaN(at)) return null;
    return Math.max(0, Math.floor((nowMs - at) / 60000));
  }

  function ageText(m) {
    if (m === 0) return 'just now';
    if (m < 60) return `${m} min`;
    if (m < 1440) return `${Math.round(m / 60)} h`;
    return `${Math.round(m / 1440)} d`;
  }

  function clockText(ms) {
    const d = new Date(ms);
    const h = d.getHours();
    const mm = d.getMinutes();
    return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  }

  function resetText(iso, nowMs) {
    const ms = Date.parse(iso);
    if (!iso || Number.isNaN(ms)) return '';
    const d = new Date(ms);
    const h = d.getHours();
    const mm = d.getMinutes();
    const time = `${h % 12 === 0 ? 12 : h % 12}${mm === 0 ? '' : ':' + String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
    return d.toDateString() === new Date(nowMs).toDateString() ? time : `${DAYS[d.getDay()]} ${time}`;
  }

  function buildAnswer(item, machine, press, date, hex4) {
    const words = String((press && press.words) || '').trim();
    const pick = press && press.pick !== undefined && press.pick !== null && press.pick !== '' ? String(press.pick) : null;
    const kind = item.kind;
    const isGate = GATE_KINDS.includes(kind);
    const isAsk = kind === 'question' || kind === 'own' || kind === 'overturn';
    const doesNotFit = { error: 'That button does not fit this item.' };
    if (isGate) {
      if (pick === null || !GATE_PICKS.includes(pick)) return doesNotFit;
      if (pick === 'change' && !words) return { error: 'Type what to change before sending.' };
      if (pick !== 'change' && words) return { error: 'Send a pick or typed words, not both.' };
    } else if (isAsk) {
      if (pick !== null && !/^[A-Z]$/.test(pick) && !/^Q\d+ [A-Z](, Q\d+ [A-Z])*$/.test(pick)) return doesNotFit;
      if (pick !== null && words) return { error: 'Send a pick or typed words, not both.' };
      if (pick === null && !words) return { error: 'Type an answer before sending.' };
    } else if (kind === 'waiting') {
      if (pick !== null) return doesNotFit;
      if (!words) return { error: 'Type an answer before sending.' };
    } else {
      return doesNotFit;
    }
    const tag = item.item.slice(item.item.indexOf('#') + 1);
    let label = 'your answer';
    if (isGate) label = GATE_LABELS[pick];
    else if (pick !== null) label = pick;
    const id = 'a' + date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + hex4;
    const record = {
      id,
      item: item.item,
      kind,
      repo: item.repo,
      slug: item.slug ? item.slug : null,
      qid: isAsk ? tag : null,
      pick,
      words: words ? words : null,
      head: kind === 'gate2' ? item.head || null : null,
      label,
      at: date.toISOString(),
      machine: SENT_TO,
      for: machine,
    };
    return { record };
  }

  function buildMessage(target, words, date, hex4) {
    const text = String(words || '').trim();
    if (!text) return { error: 'Type a message before sending.' };
    if (text.length > MESSAGE_LIMIT) return { error: 'A message holds at most 2000 characters.' };
    const stamp = date.toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const record = {
      id: `a${stamp}-${hex4}`,
      item: `${target.repo}#m${stamp}`,
      kind: 'message',
      repo: target.repo,
      slug: null,
      qid: null,
      pick: null,
      words: text,
      head: null,
      label: 'Message',
      at: date.toISOString(),
      machine: SENT_TO,
      for: target.machine,
    };
    return { record };
  }

  function talkOf(boards, machine, pending, sentHere, staleOf) {
    const shown = MACHINES.filter((m) => machine === 'all' || machine === m);
    const listening = [];
    for (const m of MACHINES) {
      const board = boards[m];
      for (const repo of [...((board && !staleOf(m) && board.supervisors) || [])].sort()) listening.push({ key: `${repo}@${m}`, repo, machine: m });
    }
    const targets = listening.filter((t) => shown.includes(t.machine));
    const found = new Map();
    const add = (entry) => {
      if (!found.has(entry.id)) found.set(entry.id, entry);
    };
    for (const m of shown) {
      const board = boards[m];
      for (const x of (board && board.messages) || []) {
        const replies = Array.isArray(x.replies) ? x.replies : [];
        add({ id: x.id, repo: x.repo, machine: m, words: x.words, at: x.at, replies, state: replies.length > 0 ? 'replied' : 'waiting' });
      }
    }
    for (const p of pending.concat(sentHere)) {
      if (p.kind !== 'message' || !p.id || !shown.includes(p.machine)) continue;
      add({ id: p.id, repo: p.repo, machine: p.machine, words: p.words, at: p.at, replies: [], state: 'sent' });
    }
    const messages = [...found.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? 1 : -1));
    return { targets, messages, listening };
  }

  function tapRecord(run, kind, machine, date, hex4) {
    const id = 'a' + date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + hex4;
    return {
      id,
      item: `${run.repo}/${run.slug}#${kind}`,
      kind,
      repo: run.repo,
      slug: run.slug,
      qid: null,
      pick: null,
      words: null,
      head: null,
      label: TAP_LABELS[kind],
      at: date.toISOString(),
      machine: SENT_TO,
      for: machine,
    };
  }

  function buildPause(item, machine, date, hex4) {
    if (!item || item.kind !== 'question' || !item.slug) return { error: 'That button does not fit this item.' };
    return { record: tapRecord(item, 'pause', machine, date, hex4) };
  }

  function buildControl(run, kind, date, hex4) {
    if (!run || !run.controls.buttons.includes(kind)) return { error: 'That button does not fit this item.' };
    return { record: tapRecord(run, kind, run.machine, date, hex4) };
  }

  function controlsOf(run, machine, pending, sentHere) {
    const none = { buttons: [], sent: '', going: '' };
    if (run.live === 'off' || run.live === 'done') return none;
    const paused = run.isPaused === true;
    const counts = { start: run.stage === 'queued', pause: !paused, resume: paused };
    const onItsWay = (kind) => {
      const item = `${run.repo}/${run.slug}#${kind}`;
      return run[`${kind}Sent`] === true || pending.concat(sentHere).some((p) => p.machine === machine && p.item === item);
    };
    const sent = Object.keys(TAP_LABELS).find((kind) => counts[kind] && onItsWay(kind));
    if (sent) return { buttons: [], sent: `${TAP_LABELS[sent]} sent · waiting for the ${machine}`, going: sent };
    if (paused) return { buttons: typeof run.resumeSent === 'boolean' ? ['resume'] : [], sent: '', going: '' };
    const buttons = [];
    if (typeof run.startSent === 'boolean' && run.live === 'on' && run.stage === 'queued' && !run.waitsFor && !(run.waitReason && run.waitReason.kind === 'hold')) buttons.push('start');
    if (typeof run.pauseSent === 'boolean') buttons.push('pause');
    return { buttons, sent: '', going: '' };
  }

  function stageIndexOf(stage) {
    const i = STAGES.indexOf(stage);
    return i < 0 ? 0 : i;
  }

  function prNumber(url) {
    const m = /\/pull\/(\d+)/.exec(String(url || ''));
    return m ? m[1] : '';
  }

  function latestWorker(run) {
    const dated = (run.workers || []).filter((w) => w && w.at && w.text && !Number.isNaN(Date.parse(w.at)));
    if (dated.length === 0) return null;
    return dated.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a));
  }

  function workerAge(w, nowMs) {
    const m = minutesSince(w.at, nowMs);
    return m === null ? '' : ` · ${ageText(m)} ago`;
  }

  function healthMinutes(run, finding) {
    const h = (run.health || []).find((x) => x && x.finding === finding);
    return h && typeof h.minutes === 'number' ? h.minutes : null;
  }

  function stoppedPill(run, n) {
    const status = run.status || {};
    const who = status.role || 'worker';
    switch (status.kind) {
      case 'stalled':
        return `No progress for ${n} min`;
      case 'permission':
        return 'Stuck at a permission prompt';
      case 'gone':
        return `${who} is gone`;
      case 'error':
        return `${who} stopped on an error`;
      case 'blocked': {
        const m = healthMinutes(run, 'BLOCKED');
        return m === null ? 'Blocked' : `Blocked ${m} min`;
      }
      case 'quiet': {
        const m = healthMinutes(run, 'QUIET');
        return `Quiet ${m === null ? n : m} min`;
      }
      default:
        return 'Stopped';
    }
  }

  function progressPills(run) {
    const p = run.progress;
    const pills = [];
    if (!p) return pills;
    if (run.step === 10 && p.review) pills.push({ text: `Review round ${p.review.round} of ${p.review.cap}`, tone: 'info' });
    if (p.ci) pills.push({ text: `CI ${p.ci.done} of ${p.ci.total} checks · ${p.ci.minutes} min`, tone: 'info' });
    if (p.ci && p.ci.failed > 0 && p.ciFix) pills.push({ text: `${p.ci.failed} failed · fix ${p.ciFix.n} of ${p.ciFix.cap}`, tone: 'bad' });
    if (p.note) pills.push({ text: p.note, tone: 'info' });
    return pills;
  }

  const isGithubLink = (href) => String(href).startsWith('https://github.com/');

  function runDetails(run, nowMs) {
    const details = [];
    for (const w of run.workers || []) details.push({ term: w.role, text: `${w.text || ''}${w.at ? workerAge(w, nowMs) : ''}` });
    if (run.attach) details.push({ term: 'attach', text: run.attach, copy: true });
    if (run.pr) details.push({ term: 'pull request', text: `#${prNumber(run.pr)} on GitHub`, href: run.pr });
    const pages = run.pages || {};
    if (pages.plan) details.push(isGithubLink(pages.plan) ? { term: 'plan', text: 'Plan', href: pages.plan } : { term: 'plan page', text: 'Plan page', href: pages.plan });
    if (pages.mock) details.push({ term: 'mock page', text: 'Mock page', href: pages.mock });
    if (pages.evidence && pages.evidence !== run.pr) details.push({ term: 'evidence page', text: 'Evidence page', href: pages.evidence });
    if (run.reviewedHead) {
      details.push({ term: 'review', text: run.reviewedHead.text });
      for (const row of run.reviewedHead.rows || []) details.push({ term: '', text: String(row).trim() });
    }
    return details;
  }

  function groupOf(run) {
    if (run.live === 'you') return 'you';
    if (run.live === 'off') return 'stopped';
    if (run.live === 'done') return 'done';
    if (run.live === 'paused') return 'queued';
    if (run.stage === 'queued' || run.stage === 'ready to merge') return 'queued';
    return 'moving';
  }

  const agoWords = (m) => (m === 0 ? 'just now' : `${ageText(m)} ago`);
  const capital = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

  const STEP_WORDS = {
    0: 'Getting set up',
    1: 'Reading the request',
    2: 'Asking you questions first',
    3: 'Writing the plan',
    4: 'Writing the plan',
    5: 'Writing the plan',
    6: 'Checking the plan',
    8: 'Starting the builder',
    9: 'Writing the code',
    10: 'A reviewer is reading the code',
    11: 'Opening the pull request',
    12: 'GitHub is running the tests',
    15: 'Cleaning up',
  };
  const ASK_WORDS = { gate1: 'Approve the plan?', gate2: 'Approve the merge?', mock: 'Quick look at a picture', question: 'Answer a question', own: 'Answer a question', waiting: 'Answer it' };
  const ON_EXPLAIN = {
    planning: 'The planner is reading the code and writing the plan. Nothing is built until you approve it.',
    building: 'The builder is writing the code and its tests.',
    'in review': 'A reviewer reads the code and the builder fixes what it finds. Then GitHub runs the tests.',
    'ready to merge': 'Code review and the GitHub tests passed. It waits its turn to come to you.',
  };
  const ON_NEXT = {
    planning: 'the plan comes to you to approve.',
    building: 'a reviewer reads the code.',
    'in review': 'when review passes and the GitHub tests pass, it comes to you to approve the merge.',
    'ready to merge': 'it comes to you to approve the merge.',
  };
  const QUEUED_NEXT = {
    run: 'building starts once that is done.',
    hold: 'building starts once that is done.',
    spot: 'building starts on its own when a spot frees up.',
    ready: 'its supervisor starts it.',
    stuck: 'tell its supervisor what to do about that run.',
  };
  const QUEUED_WAITING = { tone: 'good', text: 'Nothing wrong. Waiting in line is expected.' };
  const QUEUED_HEALTH = {
    run: QUEUED_WAITING,
    hold: QUEUED_WAITING,
    spot: QUEUED_WAITING,
    ready: { tone: 'hold', text: 'Maybe. It can start now, but it has not started yet.' },
    stuck: { tone: 'bad', text: 'Yes. It waits for a run that was stopped.' },
  };
  const QUEUED_UNKNOWN = { tone: 'hold', text: 'Cannot tell. The board could not work out why this run waits.' };

  function waitOf(run) {
    if (run.waitReason) return run.waitReason;
    if (!run.waitsFor) return null;
    const label = String(run.waitsFor.label || '');
    return { kind: 'run', text: label, detail: `It changes some of the same files: ${(run.waitsFor.files || []).join(', ')}.` };
  }

  const YOU_EXPLAIN = {
    queued: 'The planner finished. Nothing is built until you approve.',
    'ready to merge': 'Everything passed. It waits for your OK to merge.',
  };
  const YOU_NEXT = {
    queued: 'Approve and building starts. Change and the planner rewrites it. Stop and the run ends.',
    'ready to merge': 'Approve and it merges into main.',
  };
  const JOBS = { builder: 'writes the code', reviewer: 'checks the code', foreman: 'runs the steps', architect: 'writes the plan', supervisor: 'runs the crew' };

  function askOf(run, machine, questions) {
    const mine = questions.filter((q) => q.machine === machine && q.repo === run.repo && q.slug === run.slug);
    const open = mine.find((q) => !q.sent);
    return {
      askKey: open ? open.key : null,
      askKind: open ? open.kind : null,
      askMinutes: open ? open.minutes : null,
      answered: !open && mine.some((q) => q.sent),
    };
  }

  function nowWords(run, ask, machine) {
    if (run.live === 'you') {
      if (ask.askKey !== null) return ASK_WORDS[ask.askKind] || 'Waiting for your answer';
      return ask.answered ? `Answer sent. Waiting for the ${machine} to pick it up.` : 'Waiting for your answer';
    }
    if (run.live === 'paused') return 'On hold until you resume it';
    if (run.live !== 'on') return '';
    if (run.stage === 'queued') {
      const why = waitOf(run);
      return why ? capital(String(why.text || '')) : 'Cannot tell why it waits';
    }
    if (run.stage === 'ready to merge') return 'Waiting its turn to merge';
    if (run.stage === 'planning' || run.stage === 'building' || run.stage === 'in review') return STEP_WORDS[run.step] || '';
    return '';
  }

  function explainOf(run, last) {
    if (run.live === 'on') {
      if (run.stage === 'queued') {
        const why = waitOf(run);
        return `Plan approved. ${why ? why.detail : 'The board could not work out the build order.'}`;
      }
      return ON_EXPLAIN[run.stage] || '';
    }
    if (run.live === 'you') return YOU_EXPLAIN[run.stage] || 'The crew is waiting for your answer before it goes on.';
    if (run.live === 'paused') return 'You asked it to wait. It will not go on by itself.';
    if (run.live === 'off') return last ? `Last thing it did: ${last.text}.` : 'It stopped here.';
    return '';
  }

  function pausedNext(run, controls, machine) {
    if (controls.buttons.includes('resume')) {
      return run.stage === 'queued' ? 'press Resume this run below, and it goes back in line to start.' : 'press Resume this run below, and it goes on from where it stopped.';
    }
    if (controls.going === 'resume') return `it goes on once the ${machine} takes your Resume.`;
    return 'it goes on when you tell its supervisor to start it.';
  }

  function nextOf(run, ask, machine, controls) {
    if (run.live === 'on') {
      const why = run.stage === 'queued' ? waitOf(run) : null;
      const text = run.stage === 'queued' ? why && QUEUED_NEXT[why.kind] : ON_NEXT[run.stage];
      return text ? { label: 'Next:', text } : null;
    }
    if (run.live === 'you') {
      if (controls.buttons.includes('resume')) return { label: 'Next:', text: 'it stays on hold until you press Resume this run below, even after you answer.' };
      if (ask.answered) return { label: 'Next:', text: `the run goes on once the ${machine} takes your answer.` };
      return { label: 'Next:', text: YOU_NEXT[run.stage] || 'answer the card at the top, and the run goes on.' };
    }
    if (run.live === 'paused') return { label: 'Next:', text: pausedNext(run, controls, machine) };
    if (run.live === 'off') {
      const status = run.status || {};
      if (!run.attach) return { label: 'What you can do:', text: `ask the supervisor on the ${machine} what happened.` };
      if (status.kind === 'permission') return { label: 'What you can do:', text: `open it on the ${machine} with the attach command below and answer the prompt.` };
      return { label: 'What you can do:', text: `open it on the ${machine} with the attach command below and see where it is stuck.` };
    }
    return null;
  }

  function offWords(run, n) {
    const status = run.status || {};
    const role = status.role || 'worker';
    switch (status.kind) {
      case 'stalled':
        return `The ${status.role || 'run'} has done nothing for ${n} min. It will not move on by itself.`;
      case 'permission':
        return `The ${role} is waiting for someone to allow a command on the {machine}.`;
      case 'gone':
        return `The ${role} is gone.`;
      case 'error':
        return `The ${role} stopped on an error.`;
      case 'blocked':
        return `The ${role} is blocked.`;
      case 'quiet': {
        const m = healthMinutes(run, 'QUIET');
        return `The ${role} has been quiet for ${m === null ? n : m} min.`;
      }
      default:
        return 'It stopped.';
    }
  }

  function healthOf(run, ask, machine, n, worker, nowMs) {
    const bad = (text) => ({ tone: 'bad', text });
    if (run.live === 'off') return bad(`Yes. ${offWords(run, n).replace('{machine}', machine)}`);
    if (run.isFailing === true) return bad('Yes. Some GitHub checks failed; the crew is fixing them.');
    if (run.isRework === true) return bad('Yes. Code review sent it back to be planned again.');
    if (run.live === 'you') {
      if (ask.answered) return { tone: 'you', text: `Answer sent. Waiting for the ${machine} to pick it up.` };
      return { tone: 'you', text: 'Nothing wrong. It is only waiting for your answer.' };
    }
    if (run.live === 'paused') return { tone: 'hold', text: 'Nothing wrong. It is paused on purpose.' };
    if (run.live === 'done') return { tone: 'good', text: 'Finished. The change is in; the crew is clearing away its work folder.' };
    if ((run.status || {}).kind === 'stalled') return { tone: 'hold', text: `Maybe. Nothing has changed for ${n} min, and the worker list on the ${machine} was not read.` };
    if (run.live === 'on' && run.stage === 'queued') {
      const why = waitOf(run);
      return { ...((why && QUEUED_HEALTH[why.kind]) || QUEUED_UNKNOWN) };
    }
    if (run.stage === 'queued' || run.stage === 'ready to merge') return { ...QUEUED_WAITING };
    if (worker) return { tone: 'good', text: `Nothing wrong. The ${worker.role} did something ${agoWords(minutesSince(worker.at, nowMs))}.` };
    return { tone: 'good', text: 'Nothing wrong.' };
  }

  function whoOf(run, nowMs) {
    return (run.workers || [])
      .filter((w) => w && w.text)
      .map((w) => {
        const m = w.at ? minutesSince(w.at, nowMs) : null;
        return { role: capital(String(w.role || '')), job: JOBS[w.role] || '', text: w.text, age: m === null ? '' : agoWords(m) };
      });
  }

  function linksOf(run) {
    const links = [];
    if (run.pr) links.push({ text: `Pull request #${prNumber(run.pr)} on GitHub`, href: run.pr });
    const pages = run.pages || {};
    if (pages.plan) links.push({ text: isGithubLink(pages.plan) ? 'Plan' : 'Plan page', href: pages.plan });
    if (pages.mock) links.push({ text: 'Mock page', href: pages.mock });
    if (pages.evidence && pages.evidence !== run.pr) links.push({ text: 'Evidence page', href: pages.evidence });
    return links;
  }

  function techOf(run, machine, idx) {
    const rows = [{ term: 'run', text: run.number === null || run.number === undefined ? `${run.repo} · ${machine}` : `${run.repo} #${run.number} · ${machine}` }];
    rows.push({ term: 'step', text: `${STAGE_TITLES[idx]} · step ${run.step}, ${run.stepLabel}` });
    if (run.attach && run.live !== 'off') rows.push({ term: 'attach', text: run.attach, copy: true });
    if (run.reviewedHead) {
      rows.push({ term: 'review', text: run.reviewedHead.text });
      for (const row of run.reviewedHead.rows || []) rows.push({ term: '', text: String(row).trim() });
    }
    for (const h of run.health || []) rows.push({ term: 'health', text: `${h.finding} · ${h.role}` });
    return rows;
  }

  function runView(run, board, machine, ctx) {
    const { nowMs, sentItems, stale, boardAtMs, questions, pending, sentHere } = ctx;
    const ask = askOf(run, machine, questions || []);
    const n = minutesSince(run.since, nowMs) ?? 0;
    const idx = stageIndexOf(run.stage);
    const pills = [];
    const status = run.status || {};
    let said = '';
    let where = `${STAGE_TITLES[idx]} · step ${run.step}, ${run.stepLabel}`;
    let mark = 'here';
    if (run.live === 'you') {
      const sent = sentItems.some((s) => s.repo === run.repo && s.slug === run.slug);
      pills.push(sent ? { text: 'Answer sent', tone: 'info' } : { text: 'Needs you', tone: 'you' });
      mark = 'you';
    } else if (run.live === 'off') {
      pills.push({ text: stoppedPill(run, n), tone: 'bad' });
      mark = 'stall';
    } else if (run.live === 'paused') {
      pills.push({ text: 'Paused', tone: 'plain' });
    } else if (run.live === 'done') {
      pills.push({ text: `Merged ${ageText(n)} ago`, tone: 'ok' });
      where = 'cleaning up';
      mark = 'done';
    } else if (status.kind === 'stalled') {
      pills.push({ text: `No change for ${n} min`, tone: 'stall' });
    }
    pills.push(...progressPills(run));
    if (stale) pills.push({ text: `Last seen ${clockText(boardAtMs)}`, tone: 'bad' });

    const worker = latestWorker(run);
    const last = worker || (run.workers || []).find((w) => w && w.text);
    if (run.live === 'off') {
      said = `Stopped ${n} min ago` + (last ? ` · last step: ${last.text}` : '');
    } else if (worker) {
      said = `${worker.role}: "${worker.text}"${workerAge(worker, nowMs)}`;
    } else if (run.waitsFor) {
      const label = String(run.waitsFor.label || '');
      const files = (run.waitsFor.files || []).join(', ');
      said = `${label.charAt(0).toUpperCase()}${label.slice(1)}${files ? `: ${files}` : ''}`;
    } else if (board.workerList === 'unread') {
      said = `Worker list not read on the ${machine}`;
    }

    const strip = STAGES.map((_, i) => (i < idx ? 'done' : i === idx ? mark : ''));
    const controls = controlsOf(run, machine, pending, sentHere);
    const base = run.number === null || run.number === undefined ? machine : `#${run.number} · ${machine}`;
    return {
      key: `${run.key}@${machine}`,
      runKey: run.key,
      repo: run.repo,
      slug: run.slug,
      number: run.number === undefined ? null : run.number,
      title: run.plainTitle || run.title,
      group: groupOf(run),
      machine,
      live: run.live,
      stage: run.stage,
      stageIndex: idx,
      stageTitle: STAGE_TITLES[idx],
      stageLine: `Stage ${idx + 1} of 6: ${STAGES[idx]}`,
      step: run.step,
      pills,
      where,
      said,
      meta: base,
      metaStopped: `${run.repo} · ${base}`,
      strip,
      details: runDetails(run, nowMs),
      reviewedHead: run.reviewedHead || null,
      isFailing: run.isFailing === true,
      minutes: n,
      now: nowWords(run, ask, machine),
      ...ask,
      explain: explainOf(run, last),
      next: nextOf(run, ask, machine, controls),
      health: healthOf(run, ask, machine, n, worker, nowMs),
      ci: run.progress && run.progress.ci ? `Test run on GitHub: ${run.progress.ci.done} of ${run.progress.ci.total} checks done · ${run.progress.ci.minutes} min so far · ${run.progress.ci.failed > 0 ? `${run.progress.ci.failed} failed` : 'none failed'}` : '',
      who: whoOf(run, nowMs),
      links: linksOf(run),
      what: run.plainWhat || '',
      tech: techOf(run, machine, idx),
      attach: run.attach || '',
      controls,
    };
  }

  function sentFor(entry, machine, pending, sentHere) {
    const here = pending.find((p) => p.machine === machine && p.item === entry.item) || sentHere.find((p) => p.machine === machine && p.item === entry.item);
    if (here) return { label: here.label, waitsFor: `the ${machine}` };
    if (entry.sent) return { label: entry.sent.label, waitsFor: entry.holder || 'the supervisor' };
    return null;
  }

  const isOverturnOf = (p, machine, item) => p.kind === 'overturn' && p.machine === machine && p.item === item;

  function overturnSentFor(pick, machine, pending, sentHere) {
    const match = (p) => isOverturnOf(p, machine, pick.item);
    const here = pending.find(match) || sentHere.find(match);
    if (here) return { label: here.label, waitsFor: `the ${machine}` };
    if (pick.sent) return { label: pick.sent.label, waitsFor: pick.holder || 'the supervisor' };
    return null;
  }

  function settledOf(boards, machine, pending, sentHere, nowMs) {
    const picks = [];
    for (const m of MACHINES) {
      if (machine !== 'all' && machine !== m) continue;
      for (const entry of (boards[m] && boards[m].settled) || []) {
        picks.push({ ...entry, key: `${entry.item}@${m}`, machine: m, kind: 'overturn', minutes: minutesSince(entry.at, nowMs), sent: overturnSentFor(entry, m, pending, sentHere) });
      }
    }
    return picks.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  function windowOf(win, nowMs, red, amber) {
    if (!isObject(win) || typeof win.percent !== 'number') return null;
    const percent = Math.round(win.percent);
    return { percent, resets: win.resetsAt ? resetText(win.resetsAt, nowMs) : '', level: percent >= red ? 'bad' : percent >= amber ? 'warn' : '' };
  }

  function fableOf(fable, nowMs) {
    const w = windowOf(fable && { percent: fable.percent, resetsAt: fable.resetsAt }, nowMs, 95, 85);
    if (!w) return null;
    const readMs = Date.parse(fable.readAt);
    let age = '';
    if (!Number.isNaN(readMs) && nowMs - readMs > FABLE_OLD_MS) {
      const m = Math.floor((nowMs - readMs) / 60000);
      age = ` (${m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`} old)`;
    }
    return { ...w, age };
  }

  function accountCards(boards, machine, nowMs) {
    const names = [];
    for (const m of MACHINES) {
      const a = boards[m] && boards[m].accounts;
      if (!a || !Array.isArray(a.list)) continue;
      for (const e of a.list) if (!names.includes(e.name)) names.push(e.name);
    }
    const cards = names.map((name) => {
      const listing = MACHINES.filter((m) => {
        const a = boards[m] && boards[m].accounts;
        return a && Array.isArray(a.list) && a.list.some((e) => e.name === name);
      });
      const latest = listing.reduce((a, b) => (Date.parse(boards[b].accounts.at) > Date.parse(boards[a].accounts.at) ? b : a));
      const entry = boards[latest].accounts.list.find((e) => e.name === name);
      const inUseOn = MACHINES.filter((m) => boards[m] && boards[m].accounts && boards[m].accounts.active === name && listing.includes(m));
      const fableFrom = inUseOn.filter((m) => boards[m].accounts.fable).reduce((a, b) => (a && Date.parse(boards[a].accounts.at) >= Date.parse(boards[b].accounts.at) ? a : b), null);
      return {
        name,
        machines: listing,
        where: listing.length === 2 ? 'PC and Mac' : `${listing[0]} only`,
        inUseOn,
        fiveHour: windowOf(entry.fiveHour, nowMs, 90, 80),
        week: windowOf(entry.week, nowMs, 95, 85),
        fable: fableFrom ? fableOf(boards[fableFrom].accounts.fable, nowMs) : null,
      };
    });
    return machine === 'all' ? cards : cards.filter((c) => c.machines.includes(machine));
  }

  function accountLines(boards, machine, nowMs, switchShownMs) {
    const lines = [];
    for (const m of MACHINES) {
      if (machine !== 'all' && machine !== m) continue;
      const a = boards[m] && boards[m].accounts;
      if (!a) continue;
      const switchedMs = a.lastSwitch ? Date.parse(a.lastSwitch.at) : NaN;
      if (a.lastSwitch && !Number.isNaN(switchedMs) && nowMs - switchedMs < switchShownMs) {
        lines.push({ tone: 'warn', text: `${m} switched to ${a.lastSwitch.to} at ${clockText(switchedMs)} · new chats in Orca on the ${m} start on ${a.lastSwitch.to}` });
      }
      if (a.bothNear) lines.push({ tone: 'bad', text: `${m}: both accounts near their limits · paid usage on, up to your limit in Claude settings` });
    }
    return lines;
  }

  function computerStates(boards, nowMs, staleMs) {
    return MACHINES.map((machine) => {
      const board = boards[machine];
      if (!board) return { machine, status: 'missing', stale: false, at: null, outageLine: '', lines: [`The ${machine} has not reported yet.`] };
      const atMs = Date.parse(board.at);
      const lines = [];
      let status = 'ok';
      let stale = false;
      if (board.error !== null && board.error !== undefined) {
        status = 'error';
        lines.push(`The ${machine} could not build its board: ${board.error}`);
      }
      if (!Number.isNaN(atMs) && nowMs - atMs > staleMs) {
        stale = true;
        if (status === 'ok') status = 'stale';
        const minutes = Math.floor((nowMs - atMs) / 60000);
        const count = (board.runs || []).length;
        lines.push(`The ${machine} has not reported for ${minutes} minutes. Its ${count} ${plural(count, 'run', 'runs')} below show what it last said at ${clockText(atMs)}. Answers you send to ${machine} runs wait on GitHub until it is back.`);
      }
      let outageLine = '';
      const outage = board.outage;
      if (outage && nowMs - Date.parse(outage.to) < OUTAGE_GONE_MS) {
        const words = OUTAGE_WORDS[outage.reason] || OTHER_OUTAGE_WORDS;
        outageLine = `The ${machine} could not reach GitHub from ${clockText(Date.parse(outage.from))} to ${clockText(Date.parse(outage.to))}: ${words}.`;
        lines.push(outageLine);
      }
      return { machine, status, stale, at: board.at, outageLine, lines };
    });
  }

  function emptyModel(nowMs) {
    return {
      state: 'loading',
      nowMs,
      computers: [],
      questions: [],
      settled: [],
      count: 0,
      oldestMinutes: null,
      runs: { stopped: [], repos: [], shown: 0, total: 0, repoCount: 0 },
      counts: { moving: 0, you: 0, queued: 0, stopped: 0, done: 0, all: 0 },
      groups: groupsOf([], { moving: 0, you: 0, queued: 0, stopped: 0, done: 0, all: 0 }),
      repoChips: [],
      hiddenLine: '',
      allRuns: [],
      accounts: { cards: [], lines: [] },
      since: null,
      talk: { targets: [], messages: [], listening: [] },
    };
  }

  function sinceOf(allRuns, seen, nowMs) {
    if (!seen || !isObject(seen.runs)) return null;
    let merged = 0;
    let moved = 0;
    let stopped = 0;
    for (const r of allRuns) {
      const was = seen.runs[r.key];
      if (!was) continue;
      if (r.stageIndex === 5) {
        if (was.stageIndex !== 5) merged += 1;
      } else if (r.stageIndex > was.stageIndex) moved += 1;
      if (r.live === 'off' && was.live !== 'off') stopped += 1;
    }
    const minutes = Math.max(0, Math.floor((nowMs - seen.atMs) / 60000));
    const head = `Since you looked ${ageText(minutes)} ago:`;
    const text = merged + moved + stopped === 0 ? `${head} nothing changed.` : `${head} ${merged} ${merged === 1 ? 'run' : 'runs'} merged, ${moved} moved forward, ${stopped} stopped.`;
    return { minutes, merged, moved, stopped, text };
  }

  function countsOf(kept) {
    const counts = { moving: 0, you: 0, queued: 0, stopped: 0, done: 0, all: kept.length };
    for (const r of kept) counts[r.group] += 1;
    return counts;
  }

  const YOU_LABELS = { gate1: 'Plan approval', gate2: 'OK to merge', mock: 'Quick look', question: 'Question', own: 'Question', waiting: 'Waiting' };

  function youLine(runs) {
    if (runs.length === 0) return 'Nothing waits on you';
    const ageOf = (r) => (r.askKey === null || r.askMinutes === null || r.askMinutes === undefined ? -1 : r.askMinutes);
    const sorted = runs.map((r, i) => ({ r, i })).sort((a, b) => ageOf(b.r) - ageOf(a.r) || a.i - b.i);
    return sorted
      .slice(0, 3)
      .map(({ r }) => {
        if (r.answered) return 'Answer sent';
        const label = YOU_LABELS[r.askKind] || 'Waiting';
        return r.askKey !== null && r.askMinutes !== null && r.askMinutes !== undefined ? `${label} ${ageText(r.askMinutes)}` : label;
      })
      .join(' · ');
  }

  function groupsOf(kept, counts) {
    const by = (g) => kept.filter((r) => r.group === g);
    const moving = by('moving');
    const queued = by('queued');
    const stopped = by('stopped');
    const done = by('done');
    const problems = moving.filter((r) => r.isFailing || r.pills.some((p) => p.tone === 'bad')).length;
    const held = queued.filter((r) => r.live === 'paused').length;
    const over = counts.stopped + counts.done;
    let movingSub = 'Nothing is being worked on right now';
    if (moving.length > 0) movingSub = problems === 0 ? 'Being worked on now · nothing wrong' : 'Being worked on now · ';
    return [
      { key: 'moving', name: 'Moving', count: counts.moving, sub: movingSub, subBad: problems > 0 ? `${problems} with a problem` : '', runs: moving },
      { key: 'you', name: 'Waiting on you', count: counts.you, sub: youLine(by('you')), subBad: '', runs: by('you') },
      { key: 'queued', name: 'Queued', count: counts.queued, sub: queued.length === 0 ? 'Nothing queued' : `In line to start or merge${held > 0 ? ` · ${held} on hold` : ''}`, subBad: '', runs: queued },
      {
        key: 'over',
        name: 'Stopped or done',
        count: over,
        sub: stopped.length > 0 ? ` · ${done.length} done` : `Nothing stopped · ${done.length} done`,
        subBad: stopped.length > 0 ? `${stopped.length} stopped, ${stopped.length === 1 ? 'needs' : 'need'} a look` : '',
        stopped,
        done,
      },
    ];
  }

  function repoChipsOf(runs, hidden) {
    const names = [...new Set(runs.map((r) => r.repo))].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    return names.map((repo) => ({ repo, count: runs.filter((r) => r.repo === repo).length, hidden: hidden.includes(repo) }));
  }

  function pausedWords(paused, count) {
    if (paused === 0) return '';
    if (count === 1) return ', paused';
    if (paused < count) return `, ${paused} paused`;
    return count === 2 ? ', both paused' : ', all paused';
  }

  function hiddenLineOf(chips, runs) {
    const off = chips.filter((c) => c.hidden);
    if (off.length === 0) return '';
    const parts = off.map((c) => {
      const own = runs.filter((r) => r.repo === c.repo);
      const waiting = own.filter((r) => r.group === 'you').length;
      const stopped = own.filter((r) => r.group === 'stopped').length;
      const paused = own.filter((r) => r.live === 'paused').length;
      const states = `${waiting > 0 ? `, ${waiting} waiting on you` : ''}${stopped > 0 ? `, ${stopped} stopped` : ''}${pausedWords(paused, c.count)}`;
      return `${c.repo} (${c.count} ${plural(c.count, 'run', 'runs')}${states})`;
    });
    let last = 'Tap one to show its runs again.';
    if (off.length === 1) last = off[0].count === 1 ? 'Tap it to show it again.' : 'Tap it to show them again.';
    return `Hidden: ${parts.join(', ')}. ${last}`;
  }

  function mergeBoards(input) {
    const { boards, pending = [], sentHere = [], machine = 'all', hidden = [], nowMs, seen = null, staleMs = STALE_MS, switchShownMs = SWITCH_SHOWN_MS } = input;
    if (boards === null || boards === undefined) return emptyModel(nowMs);
    const computers = computerStates(boards, nowMs, staleMs);
    const staleOf = (m) => computers.find((c) => c.machine === m).stale;
    const questions = [];
    for (const m of MACHINES) {
      const board = boards[m];
      if (!board) continue;
      for (const entry of board.inbox || []) {
        const run = (board.runs || []).find((r) => r.repo === entry.repo && r.slug === entry.slug);
        const pauseItem = `${entry.repo}/${entry.slug}#pause`;
        const pauseHere = !!entry.slug && (pending.some((p) => p.machine === m && p.item === pauseItem) || sentHere.some((p) => p.machine === m && p.item === pauseItem));
        questions.push({
          ...entry,
          key: `${entry.item}@${m}`,
          machine: m,
          minutes: minutesSince(entry.since, nowMs),
          sent: sentFor(entry, m, pending, sentHere),
          reviewedHead: run && run.reviewedHead ? run.reviewedHead : null,
          runPlain: run && (run.plainTitle || run.plainWhat) ? { title: run.plainTitle || '', what: run.plainWhat || '' } : null,
          runPaused: !!run && run.isPaused === true,
          takesPause: !!run && typeof run.pauseSent === 'boolean',
          pause: pauseHere || (!!run && run.pauseSent === true) ? { label: 'Pause', waitsFor: `the ${m}` } : null,
        });
      }
    }
    const sinceMs = (q) => (q.since && !Number.isNaN(Date.parse(q.since)) ? Date.parse(q.since) : Infinity);
    questions.sort((a, b) => (sinceMs(a) === sinceMs(b) ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : sinceMs(a) < sinceMs(b) ? -1 : 1));

    const allRuns = [];
    for (const m of MACHINES) {
      const board = boards[m];
      if (!board) continue;
      const sentItems = questions.filter((q) => q.machine === m && q.sent);
      const stale = staleOf(m);
      for (const run of board.runs || []) allRuns.push(runView(run, board, m, { nowMs, sentItems, stale, boardAtMs: Date.parse(board.at), questions, pending, sentHere }));
    }
    const kept = machine === 'all' ? allRuns : allRuns.filter((r) => r.machine === machine);
    const keptQuestions = machine === 'all' ? questions : questions.filter((q) => q.machine === machine);
    const stopped = kept.filter((r) => r.live === 'off').map((r) => ({ ...r, meta: r.metaStopped }));
    const byRepo = new Map();
    for (const r of kept) {
      if (r.live === 'off') continue;
      if (!byRepo.has(r.repo)) byRepo.set(r.repo, []);
      byRepo.get(r.repo).push(r);
    }
    const repos = [...byRepo.keys()].sort().map((repo) => ({ repo, runs: byRepo.get(repo) }));
    const counts = countsOf(kept);
    const shown = kept.filter((r) => !hidden.includes(r.repo));
    const repoChips = repoChipsOf(kept, hidden);
    const unsent = keptQuestions.filter((q) => !q.sent);
    const state = allRuns.length === 0 && questions.length === 0 ? 'empty' : unsent.length === 0 ? 'clear' : 'waiting';
    return {
      state,
      nowMs,
      machine,
      computers,
      questions: keptQuestions,
      settled: settledOf(boards, machine, pending, sentHere, nowMs),
      count: unsent.length,
      oldestMinutes: unsent.length === 0 ? null : minutesSince(unsent[0].since, nowMs),
      runs: { stopped, repos, shown: shown.length, total: allRuns.length, repoCount: repos.length },
      counts,
      groups: groupsOf(shown, countsOf(shown)),
      repoChips,
      hiddenLine: hiddenLineOf(repoChips, kept),
      allRuns,
      accounts: { cards: accountCards(boards, machine, nowMs), lines: accountLines(boards, machine, nowMs, switchShownMs) },
      since: sinceOf(allRuns, seen, nowMs),
      talk: talkOf(boards, machine, pending, sentHere, staleOf),
    };
  }

  function seenSnapshot(model, nowMs) {
    const runs = {};
    for (const r of model.allRuns) runs[r.key] = { stageIndex: r.stageIndex, live: r.live };
    return { atMs: nowMs, runs };
  }

  function settleSent(sentHere, pending, boards) {
    const kept = [];
    for (const e of sentHere) {
      const board = boards && boards[e.machine];
      if (e.kind === 'overturn') {
        if (!board) {
          kept.push({ ...e });
          continue;
        }
        const pick = (board.settled || []).find((x) => x.item === e.item);
        if (!pick || pick.overturnedAt) continue;
        if (pending.some((p) => isOverturnOf(p, e.machine, e.item)) || pick.sent) kept.push({ ...e, seenOnBranch: true });
        else if (e.seenOnBranch || Date.parse(board.at) > Date.parse(e.at)) continue;
        else kept.push({ ...e });
        continue;
      }
      if (e.kind === 'message') {
        if (board && (board.messages || []).some((x) => x.id === e.id)) continue;
        if (pending.some((p) => p.machine === e.machine && p.item === e.item)) kept.push({ ...e, seenOnBranch: true });
        else if (board && (e.seenOnBranch || Date.parse(board.at) > Date.parse(e.at))) continue;
        else kept.push({ ...e });
        continue;
      }
      const tap =Object.keys(TAP_LABELS).find((kind) => e.item.endsWith(`#${kind}`));
      if (tap) {
        const runKey = e.item.slice(0, -`#${tap}`.length);
        const onBranch = pending.some((p) => p.machine === e.machine && p.item === e.item);
        const run = board ? (board.runs || []).find((r) => `${r.repo}/${r.slug}` === runKey) : null;
        const moved = { start: (r) => r.stage !== 'queued', pause: (r) => r.isPaused === true, resume: (r) => r.isPaused === false };
        if (board && (!run || moved[tap](run))) continue;
        if (onBranch || (run && run[`${tap}Sent`] === true)) kept.push({ ...e, seenOnBranch: true });
        else if (e.seenOnBranch && run) continue;
        else if (run && Date.parse(board.at) > Date.parse(e.at)) continue;
        else kept.push({ ...e });
        continue;
      }
      const entry = board ? (board.inbox || []).find((x) => x.item === e.item) : null;
      if (board && !entry) continue;
      const onBranch = pending.some((p) => p.machine === e.machine && p.item === e.item) || !!(entry && entry.sent);
      if (onBranch) kept.push({ ...e, seenOnBranch: true });
      else if (e.seenOnBranch && entry && !entry.sent) continue;
      else kept.push({ ...e });
    }
    return kept;
  }

  return {
    MACHINES,
    STAGE_TITLES,
    STAGE_NAMES,
    ageText,
    agoWords,
    clockText,
    resetText,
    minutesSince,
    buildAnswer,
    buildMessage,
    buildPause,
    buildControl,
    groupOf,
    mergeBoards,
    seenSnapshot,
    settleSent,
    plural,
  };
});
