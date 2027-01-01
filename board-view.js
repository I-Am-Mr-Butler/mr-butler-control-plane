(function (root, make) {
  const m = make();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.BoardView = m;
})(this, function () {
  const inNode = typeof module === 'object' && module.exports;
  const Model = inNode ? require('./board-model.js') : globalThis.BoardModel;
  const Api = inNode ? require('./board-api.js') : globalThis.BoardApi;

  const ALLOWED_ATTRS = /^(class|id|href|target|rel|type|role|placeholder|autocomplete|hidden|disabled|src|alt|aria-[\w-]+|data-[\w-]+)$/;
  const BOOLEAN_ATTRS = ['hidden', 'disabled'];
  const SAFE_LINK = /^https:\/\/(claude\.ai|github\.com)\//;
  const EVENTS = ['click', 'input', 'keydown', 'submit', 'toggle'];
  const TOAST_MS = 3200;
  const COPIED_MS = 1600;
  const GATE_WORDS = { gate1: 'Gate 1', gate2: 'Gate 2', mock: 'Quick look' };
  const GATE_PAGES = { gate1: 'Open plan page', gate2: 'Open evidence page', mock: 'Open mock page' };
  const GITHUB_PAGES = { gate1: 'Read the plan', gate2: 'Open the pull request' };
  const STOP_TAILS = { gate1: 'The plan is kept.', gate2: 'The pull request stays open.', mock: 'Nothing is built.' };
  const SUMMARY_WORDS = { gate1: 'Gate 1 · plan', gate2: 'Gate 2 · merge', mock: 'Quick look' };
  const KIND_WORDS = { gate1: 'Gate 1', gate2: 'Gate 2', mock: 'quick look', question: 'question', own: 'question', waiting: 'waiting' };
  const NUMBER_WORDS = { 2: 'two' };
  const CONTROL_BUTTONS = { start: { cls: 'btn-go', text: 'Start this run' }, pause: { cls: '', text: 'Pause this run' }, resume: { cls: 'btn-go', text: 'Resume this run' } };
  const ALERTS_ON = 'Alerts are on for this device.';
  const ALERTS_BLOCKED = "Alerts are blocked for this page. Allow notifications for Crew board in this device's settings, then open the board again.";
  const ALERTS_NONE = 'This browser cannot get alerts.';
  const ALERTS_STEPS = ['1. Tap Share in Safari.', '2. Tap Add to Home Screen, then Add.', '3. Open Crew board from your Home Screen.', '4. Paste your board key there once.', '5. Tap Turn on alerts, then Allow.'];
  const ALERTS_FIRST = 'Almost there. Tap Turn on alerts once more.';
  const ALERTS_NOT_ON = 'Alerts are not on yet. Tap Turn on alerts and choose Allow.';
  const CHOICE_TIPS = {
    gate1: { approve: 'Building starts as soon as a spot is free.', change: 'You type what to change. The planner rewrites the plan and asks you again.', stop: '{who} ends. The plan is kept; nothing is built.' },
    gate2: { approve: 'The pull request merges into main.', change: 'You type what to change. The crew fixes it before the merge and asks you again.', stop: '{who} ends. The pull request stays open.' },
    mock: { approve: 'The planner writes the plan for this look.', change: 'You type what to change. The picture is redrawn and you are asked again.', stop: '{who} ends. Nothing is built.' },
  };
  const CREW_SETTLES = { 'code review': 'a code review result', 'fix round': 'a round of fixes', 'failed check': 'a failed test check', 'plan-review cap': 'a plan check', 'tool test': 'a tool test on this computer' };
  const WENT_AHEAD = 'You had not answered after 25 minutes, so it went with its own recommendation.';
  const TALK_NONE = 'No supervisor is listening right now.';
  const TALK_GONE = 'That supervisor stopped listening. Pick another one and send again.';
  const TALK_APPROVALS = 'A message cannot approve a plan or a merge. Use the buttons on that card.';
  const MOCK_LEAD ='A rough picture of how the screen will look after this run. Nothing is built until you say yes.';

  function node(tag, cls, text, kids, extra) {
    return Object.assign({ tag, cls: cls || '', attrs: {}, text: text || '', kids: kids || [], on: {} }, extra || {});
  }

  const span = (cls, text) => node('span', cls, text);
  const para = (cls, text) => node('p', cls, text);
  const isGate = (q) => q.kind === 'gate1' || q.kind === 'gate2' || q.kind === 'mock';

  const movingLine = (n) => (n === 0 ? 'No run is moving right now' : n === 1 ? '1 run is moving right now' : `${n} runs are moving right now`);

  const groupName =(g, gi) => g.name || `Q${gi + 1}`;

  const plainTitleOf = (q) => (q.runPlain && q.runPlain.title ? q.runPlain.title : '');

  function questionTitle(q) {
    const plain = plainTitleOf(q);
    const hasRun = q.run !== null && q.run !== undefined;
    if (q.kind === 'gate1') {
      if (plain) return `OK to build this plan: ${plain}?`;
      return hasRun ? `OK to build the plan for run #${q.run}?` : 'OK to build this plan?';
    }
    if (q.kind === 'gate2') return plain ? `OK to merge: ${plain}?` : q.title;
    if (q.kind === 'mock') {
      if (plain) return `Quick look: ${plain}`;
      return hasRun ? `Quick look: check the picture for run #${q.run}` : 'Quick look: check the picture';
    }
    return q.title;
  }

  function leadOf(q) {
    if (q.kind === 'mock') return MOCK_LEAD;
    return q.runPlain && q.runPlain.what ? q.runPlain.what : '';
  }

  function choiceTips(q) {
    const who = q.run === null || q.run === undefined ? 'The run' : `Run #${q.run}`;
    const tips = CHOICE_TIPS[q.kind];
    return { approve: tips.approve, change: tips.change, stop: tips.stop.replace('{who}', who) };
  }

  function shortTitle(q) {
    if (isGate(q) && plainTitleOf(q)) return plainTitleOf(q);
    return isGate(q) && q.context ? q.context : q.title;
  }

  function placeOf(q) {
    return q.run === null || q.run === undefined ? q.repo : `${q.repo} #${q.run}`;
  }

  function metaLine(q) {
    const age = q.minutes === null || q.minutes === undefined ? '' : Model.ageText(q.minutes);
    if (isGate(q)) return `${GATE_WORDS[q.kind]} · ${placeOf(q)} · ${q.machine}${age ? ` · waiting ${age}` : ''}`;
    return `${q.label} · ${placeOf(q)} · ${q.machine}${age ? ` · asked ${age} ago` : ''}`;
  }

  function inputIdOf(model, q) {
    const at = model.questions.indexOf(q);
    return `typed-${at >= 0 ? at : model.questions.length + model.settled.indexOf(q)}`;
  }

  function onClick(name, payload) {
    return { click: [name, payload] };
  }

  function button(cls, text, name, payload, attrs) {
    return node('button', cls, text, [], { attrs: Object.assign({ type: 'button' }, attrs), on: onClick(name, payload) });
  }

  function keyScreen(ui) {
    const kids = [
      node('h1', '', 'This board needs a key'),
      para('', 'Paste your GitHub board key. Make one on github.com under Settings, Developer settings, Fine-grained tokens: for the claude-global repository only, with Contents read and write. Nothing about your runs shows without it.'),
      node('form', '', '', [
        node('input', '', '', [], { attrs: { type: 'password', id: 'keyIn', 'aria-label': 'Board key', placeholder: 'Board key', autocomplete: 'off' } }),
        node('button', 'btn-go', 'Open board', [], { attrs: { type: 'submit' } }),
      ], { attrs: { id: 'keyForm' }, on: { submit: ['submitKey', null] } }),
    ];
    if (ui.keyAlert) kids.push(node('p', 'err', ui.keyAlert, [], { attrs: { id: 'keyErr', role: 'alert' } }));
    return node('section', 'lone', '', kids);
  }

  function loadingScreen(ui) {
    const skel = (cls) => node('i', cls || '');
    return node('section', '', '', [
      node('div', 'lone', '', [node('h1', '', 'Reading both computers'), para('', 'Waiting for GitHub.')].concat(ui.toolsLine ? [para('', ui.toolsLine)] : [])),
      node('div', 'split', '', [
        node('div', 'skel', '', [skel('tall'), skel('w60'), skel('w40')]),
        node('div', 'skel', '', [skel('w40'), skel(), skel('w80'), skel(), skel('w60'), skel(), skel('w80')]),
      ]),
    ], { attrs: { 'aria-busy': 'true' } });
  }

  function emptyScreen(model) {
    const missing = model.computers.find((c) => c.status === 'missing');
    let reported;
    if (missing) reported = `The ${missing.machine} has not reported yet.`;
    else {
      const oldest = Math.min(...model.computers.map((c) => Date.parse(c.at)));
      reported = `Both computers reported ${Model.ageText(Math.max(0, Math.floor((model.nowMs - oldest) / 60000)))} ago.`;
    }
    const lone = node('section', 'lone', '', [
      node('h1', '', 'No runs are open'),
      para('', 'Neither computer has a run going, so nothing can wait on you. Start one from a supervisor session.'),
      node('div', 'row', '', [span('cmd', 'supervisor <repo>'), button('', 'Copy command', 'copyText', { id: 'command', text: 'supervisor <repo>' })]),
      para('small', reported),
    ]);
    const banners = model.computers.filter((c) => c.outageLine).map((c) => node('div', 'banner', '', [para('', c.outageLine)], { attrs: { role: 'alert' } }));
    return banners.length === 0 ? lone : node('div', '', '', [lone].concat(banners));
  }

  function accountBand(accounts, ui) {
    const win = (label, w, extra) => {
      if (!w) return node('div', 'lim lim-none');
      const cls = `lim${w.level ? ` ${w.level}` : ''}`;
      return node('div', cls, '', [
        span('lk', label),
        node('b', '', `${w.percent}%`),
        node('small', '', `${w.resets ? `resets ${w.resets}` : ''}${extra || ''}`),
        node('span', 'meter', '', [node('i', '', '', [], { width: w.percent })]),
      ]);
    };
    const cards = accounts.cards.map((c) => {
      const h2kids = [node('em', '', c.where)];
      if (c.inUseOn.length) h2kids.push(node('em', 'use', `in use on ${c.inUseOn.join(' and ')}`));
      return node('article', `acct${c.inUseOn.length ? ' own' : ''}`, '', [
        node('h2', '', c.name, h2kids),
        win('5 hours', c.fiveHour),
        win('Week', c.week),
        win('Fable week', c.fable, c.fable ? c.fable.age : ''),
      ]);
    });
    const inUse = accounts.cards.find((c) => c.inUseOn.length > 0 && c.fiveHour) || accounts.cards.find((c) => c.inUseOn.length > 0);
    let line = 'Account limits';
    if (inUse) line = `Account limits · ${inUse.name} in use on ${inUse.inUseOn.join(' and ')}${inUse.fiveHour ? ` · ${inUse.fiveHour.percent}% of 5 hours` : ''}`;
    const out = [];
    if (accounts.lines.length > 0) out.push(node('div', 'acct-lines', '', accounts.lines.map((l) => para(`switched${l.tone === 'bad' ? ' bad' : ''}`, l.text))));
    out.push(
      node('details', 'limits', '', [node('summary', '', line), node('div', 'acct-list num', '', cards)], {
        attrs: { 'aria-label': 'Account limits' },
        open: !!(ui.openDetails && ui.openDetails.limits),
        on: { toggle: ['details', 'limits'] },
      }),
    );
    return out;
  }

  function alertsBlock(ui) {
    const alerts = ui.alerts;
    if (!alerts || !alerts.state) return [];
    const kids = [];
    if (alerts.state === 'off') kids.push(button('btn-go', 'Turn on alerts', 'turnOnAlerts', null));
    else if (alerts.state === 'on') kids.push(para('', ALERTS_ON));
    else if (alerts.state === 'blocked') kids.push(para('', ALERTS_BLOCKED));
    else if (alerts.state === 'ios') {
      kids.push(
        node('details', 'fold', '', [node('summary', '', 'Get alerts on this iPhone')].concat(ALERTS_STEPS.map((s) => para('', s))), {
          open: !!(ui.openDetails && ui.openDetails.alerts),
          on: { toggle: ['details', 'alerts'] },
        }),
      );
    } else kids.push(para('', ALERTS_NONE));
    if (alerts.message) kids.push(node('p', alerts.error ? 'err' : '', alerts.message, [], { attrs: { role: 'status' } }));
    return [node('div', 'alerts', '', kids)];
  }

  function header(model, ui) {
    const n = model.count;
    const h1 = n === 0 ? 'Nothing needs you' : n === 1 ? '1 thing needs you' : `${n} things need you`;
    const c = model.counts;
    const textKids = [node('h1', '', h1)];
    if (n > 0) textKids.push(node('p', '', '', [span('', 'The oldest has waited '), node('b', '', Model.ageText(model.oldestMinutes === null ? 0 : model.oldestMinutes)), span('', '.')], { attrs: { id: 'oldest' } }));
    textKids.push(node('p', 'moving-now', movingLine(c.moving)));
    textKids.push(
      node('p', 'tally', '', [
        span('', `${c.you} ${c.you === 1 ? 'waits' : 'wait'} on you`),
        span('', `${c.queued} queued`),
        span('', `${c.stopped} stopped`),
        span('', `${c.done} done`),
        span('', `${c.all} in all`),
      ]),
    );
    if (c.stopped > 0) textKids.push(button('alarm', c.stopped === 1 ? '1 run has stopped and needs a look' : `${c.stopped} runs have stopped and need a look`, 'openGroup', 'over'));
    if (model.since) textKids.push(para('', model.since.text));
    const ask = [node('div', 'count', String(n), [], { attrs: { 'aria-hidden': 'true' } }), node('div', '', '', textKids)];
    const seg = [['all', 'Both computers'], ['PC', 'PC'], ['Mac', 'Mac']].map(([value, label]) =>
      button('', label, 'machine', value, { 'aria-pressed': String(ui.machine === value) }),
    );
    const secs = ui.pollSeconds || 10;
    const line = ui.toolsLine ? ui.toolsLine : `Updated ${ui.updatedAt ? Model.clockText(ui.updatedAt) : ''}, checks every ${secs} seconds`;
    return node('header', `since${n === 0 ? ' calm' : ''}`, '', [
      node('div', 'ask', '', ask),
      node('div', 'tools', '', [node('div', 'seg', '', seg, { attrs: { role: 'group', 'aria-label': 'Which computer' } }), span('', line)].concat(alertsBlock(ui))),
    ]);
  }

  function optionButton(opt, isRec, extra) {
    const kids = [node('b', '', opt.letter), span('what', isRec ? `${opt.text} (recommended)` : opt.text)];
    if (opt.next) kids.push(span('then', `Next: ${opt.next}`));
    if (opt.knock) kids.push(span('then', `Knock-on: ${opt.knock}`));
    return Object.assign(node('button', `opt${isRec ? ' rec' : ''}`, '', kids), extra);
  }

  function pictureNodes(q, ui) {
    return (q.pictures || []).map((p) => {
      if (p.tooBig) return node('figure', 'pic', '', [node('div', '', `${p.name} is too big to show here. Open it on the ${q.machine}.`)]);
      const gone = node('figure', 'pic', '', [node('div', '', `${p.name} is no longer on the ${q.machine}.`)]);
      if (p.missing || !p.file) return gone;
      const state = ui.pictures ? ui.pictures[`machines/${q.machine}/${p.file}`] : undefined;
      if (state === 'missing') return gone;
      if (!state || state === 'loading') return node('figure', 'pic', '', [node('div', '', `Loading ${p.name}.`)]);
      return node('figure', 'pic', '', [node('img', '', '', [], { attrs: { src: state, alt: p.name } }), node('figcaption', '', p.name)]);
    });
  }

  function reviewedNodes(q) {
    const head = q.reviewedHead;
    if (q.kind !== 'gate2' || !head) return [];
    const text = String(head.text);
    const rows = (head.rows || []).map((r) => String(r).trim());
    if (text.startsWith('✓')) return [node('ul', 'facts', '', [node('li', '', text.replace(/^✓\s*/, ''))].concat(rows.map((r) => node('li', '', r))))];
    return [para('err', text)].concat(rows.map((r) => para('small mono sub', r)));
  }

  function typedNodes(model, ui, q, placeholder) {
    const id = inputIdOf(model, q);
    return [
      node('div', 'typed', '', [
        node('input', '', '', [], {
          attrs: { type: 'text', id, 'aria-label': placeholder, placeholder, autocomplete: 'off' },
          value: ui.typed && ui.typed[q.key] ? ui.typed[q.key] : '',
          on: { input: ['type', q.key], keydown: ['typedKey', q.key] },
        }),
        button('', 'Send', 'sendTyped', q.key),
      ]),
    ];
  }

  function questionCard(model, ui, q, position, total) {
    const kids = [
      node('h2', '', questionTitle(q)),
      node('div', 'meta', '', [span('pill p-you pos', `${position} of ${total} waiting`), span('mono sub', metaLine(q))]),
    ];
    const lead = isGate(q) ? leadOf(q) : '';
    if (lead) kids.push(node('p', 'lead', lead));
    if (isGate(q) && q.context && !plainTitleOf(q)) kids.push(node('p', 'task', q.context));
    if (q.context && !isGate(q) && (q.plain || []).length === 0) kids.push(para('', q.context));
    for (const line of q.plain || []) kids.push(para('', line));
    if ((q.body || []).length > 0) {
      const openKey = `q:${q.key}`;
      kids.push(
        node('details', '', '', [node('summary', '', isGate(q) ? 'Read the notes on this plan' : 'Read the full question')].concat(q.body.map((l) => para('', l))), {
          open: !!(ui.openDetails && ui.openDetails[openKey]),
          on: { toggle: ['details', openKey] },
        }),
      );
    }
    kids.push(...pictureNodes(q, ui));
    reviewedNodes(q).forEach((x) => kids.push(x));
    const groups = q.groups || [];
    const picks = (ui.picks && ui.picks[q.key]) || {};
    if (isGate(q)) {
      const tips = choiceTips(q);
      const withTip = (b, tip) => Object.assign(b, { kids: [span('tip', tip)] });
      kids.push(
        node('div', 'choices', '', [
          withTip(button('btn-go', q.kind === 'gate2' ? 'Approve merge' : 'Approve', 'press', { key: q.key, press: { pick: 'approve' } }), tips.approve),
          withTip(button('', 'Change', 'openChange', q.key), tips.change),
          withTip(button('btn-stop', 'Stop', 'openStop', q.key), tips.stop),
        ]),
      );
      if (ui.typedOpen && ui.typedOpen[q.key]) typedNodes(model, ui, q, 'Say what to change').forEach((x) => kids.push(x));
      if (ui.errors && ui.errors[q.key]) kids.push(node('p', 'err', ui.errors[q.key], [], { attrs: { role: 'alert' } }));
      if (ui.confirm && ui.confirm[q.key]) {
        const who = q.run === null || q.run === undefined ? 'this run' : `run #${q.run}`;
        kids.push(
          node('div', 'confirm', '', [
            span('', `Stop ${who}? ${STOP_TAILS[q.kind]}`),
            node('span', 'row', '', [button('btn-stop', 'Yes, stop it', 'press', { key: q.key, press: { pick: 'stop' } }), button('', 'Keep it going', 'keep', q.key)]),
          ]),
        );
      }
      if (q.page && q.page.href) kids.push(node('a', '', (q.page.href.startsWith('https://github.com/') && GITHUB_PAGES[q.kind]) || GATE_PAGES[q.kind], [], { attrs: { href: q.page.href } }));
      if (q.context && plainTitleOf(q)) {
        const wordsKey = `w:${q.key}`;
        kids.push(
          node('details', 'fold', '', [node('summary', '', 'Show the exact wording from the run'), para('raw', q.context)], {
            open: !!(ui.openDetails && ui.openDetails[wordsKey]),
            on: { toggle: ['details', wordsKey] },
          }),
        );
      }
      return node('article', 'now q', '', kids, { attrs: { 'data-q': q.key, id: 'now-card' } });
    }
    if (q.kind === 'waiting') {
      typedNodes(model, ui, q, 'Type your answer').forEach((x) => kids.push(x));
    } else {
      if (groups.length === 1) {
        kids.push(
          node('div', 'opts', '', groups[0].options.map((o) => optionButton(o, groups[0].recommend === o.letter, { on: onClick('press', { key: q.key, press: { pick: o.letter } }), attrs: { type: 'button' } }))),
        );
      } else if (groups.length > 1) {
        groups.forEach((g, gi) => {
          kids.push(node('h3', '', groupName(g, gi)));
          kids.push(
            node('div', 'opts', '', g.options.map((o) => optionButton(o, g.recommend === o.letter, { on: onClick('toggle', { key: q.key, group: gi, letter: o.letter }), attrs: { type: 'button', 'aria-pressed': String(picks[gi] === o.letter) } }))),
          );
        });
        kids.push(button('btn-go', 'Send picks', 'sendPicks', q.key));
      }
      typedNodes(model, ui, q, groups.length > 0 ? 'Or type your own answer' : 'Type your answer').forEach((x) => kids.push(x));
      if (q.kind === 'question' && q.slug && q.takesPause) {
        if (q.runPaused) kids.push(node('div', 'row', '', [span('', 'Paused')]));
        else if (q.pause) kids.push(node('div', 'row', '', [span('', 'Pause sent · waiting for ' + q.pause.waitsFor)]));
        else kids.push(node('div', 'row', '', [button('', 'Pause', 'pause', q.key)]));
      }
      if (ui.errors && ui.errors[q.key]) kids.push(node('p', 'err', ui.errors[q.key], [], { attrs: { role: 'alert' } }));
      return node('article', 'now q', '', kids, { attrs: { 'data-q': q.key, id: 'now-card' } });
    }
    if (ui.errors && ui.errors[q.key]) kids.push(node('p', 'err', ui.errors[q.key], [], { attrs: { role: 'alert' } }));
    return node('article', 'now q', '', kids, { attrs: { 'data-q': q.key, id: 'now-card' } });
  }

  function summaryOf(q) {
    if (isGate(q)) return SUMMARY_WORDS[q.kind];
    const groups = q.groups || [];
    if (groups.length === 0) return 'Typed answer';
    const count = groups.reduce((n, g) => n + g.options.length, 0);
    const rec = groups.length === 1 ? groups[0].recommend : '';
    return rec ? `${count} options, ${rec} recommended` : `${count} options`;
  }

  function nextRow(q) {
    const age = q.minutes === null || q.minutes === undefined ? '' : ` · ${Model.ageText(q.minutes)}`;
    const left = node('div', '', '', [
      button('ttl', shortTitle(q), 'open', { key: q.key }),
      span('sum', summaryOf(q)),
      span('mono sub', `${KIND_WORDS[q.kind]} · ${placeOf(q)} · ${q.machine}${age}`),
    ]);
    const right = [];
    if (isGate(q)) {
      right.push(button('btn-go', 'Approve', 'press', { key: q.key, press: { pick: 'approve' } }));
      right.push(button('', 'Change', 'open', { key: q.key, mode: 'change' }));
      right.push(button('btn-stop', 'Stop', 'open', { key: q.key, mode: 'stop' }));
    } else {
      const groups = q.groups || [];
      if (groups.length === 1 && groups[0].recommend) right.push(button('btn-go', `Pick ${groups[0].recommend}`, 'press', { key: q.key, press: { pick: groups[0].recommend } }));
      right.push(button('', 'Read it', 'open', { key: q.key }));
    }
    return node('li', '', '', [left, node('div', 'row', '', right)]);
  }

  function pickedWords(p) {
    const groups = p.groups || [];
    if (groups.length === 1 && /^[A-Z]$/.test(p.pick)) {
      const option = groups[0].options.find((o) => o.letter === p.pick);
      if (option) return `The crew picked ${p.pick}: ${option.text}.`;
    }
    if (/^Q\d+ [A-Z](, Q\d+ [A-Z])*$/.test(p.pick)) return `The crew picked ${p.pick}.`;
    return `The crew answered: ${p.pick}`;
  }

  function whyWords(why) {
    if (why === 'go-ahead') return WENT_AHEAD;
    return Object.hasOwn(CREW_SETTLES, why) ? `The crew settles questions about ${CREW_SETTLES[why]} without asking you.` : '';
  }

  function pickControls(model, ui, p) {
    const groups = p.groups || [];
    const picks = (ui.picks && ui.picks[p.key]) || {};
    const kids = [];
    if (groups.length === 1) {
      kids.push(
        node('div', 'opts', '', groups[0].options.filter((o) => o.letter !== p.pick).map((o) => optionButton(o, false, { on: onClick('press', { key: p.key, press: { pick: o.letter } }), attrs: { type: 'button' } }))),
      );
    } else if (groups.length > 1) {
      groups.forEach((g, gi) => {
        kids.push(node('h3', '', groupName(g, gi)));
        kids.push(node('div', 'opts', '', g.options.map((o) => optionButton(o, false, { on: onClick('toggle', { key: p.key, group: gi, letter: o.letter }), attrs: { type: 'button', 'aria-pressed': String(picks[gi] === o.letter) } }))));
      });
      kids.push(button('btn-go', 'Send picks', 'sendPicks', p.key));
    }
    return kids.concat(typedNodes(model, ui, p, groups.length > 0 ? 'Or type your own answer' : 'Type your answer'));
  }

  function pickRow(model, ui, p) {
    const hasRun = p.run !== null && p.run !== undefined;
    const kids = [node('h3', '', p.title), para('mono sub', `${p.repo}${hasRun ? ` #${p.run}` : ''} · ${p.machine} · picked ${Model.agoWords(p.minutes)}`)];
    if (p.context) kids.push(para('', p.context));
    kids.push(para('', pickedWords(p)));
    const why = whyWords(p.why);
    if (why) kids.push(para('small sub', why));
    if ((p.body || []).length > 0) {
      const openKey = `s:${p.key}`;
      kids.push(
        node('details', 'fold', '', [node('summary', '', 'Read the full question')].concat(p.body.map((l) => para('', l))), {
          open: !!(ui.openDetails && ui.openDetails[openKey]),
          on: { toggle: ['details', openKey] },
        }),
      );
    }
    if (p.overturnedAt) kids.push(para('', `You changed it to: ${p.overturn}`));
    else if (p.sent) kids.push(para('', `Sent ${p.sent.label} · waiting for ${p.sent.waitsFor}`));
    else {
      if (p.notTaken) kids.push(para('err', `Your change was not taken: ${p.notTaken}`));
      pickControls(model, ui, p).forEach((x) => kids.push(x));
      if (ui.errors && ui.errors[p.key]) kids.push(node('p', 'err', ui.errors[p.key], [], { attrs: { role: 'alert' } }));
    }
    return node('li', '', '', kids);
  }

  function settledFold(model, ui) {
    const n = model.settled.length;
    if (n === 0) return null;
    return node('details', 'fold settled', '', [node('summary', '', `The crew answered ${n} ${Model.plural(n, 'question', 'questions')} for you`), node('ul', '', '', model.settled.map((p) => pickRow(model, ui, p)))], {
      open: !!(ui.openDetails && ui.openDetails.settled),
      on: { toggle: ['details', 'settled'] },
    });
  }

  function desk(model, ui) {
    const unsent = model.questions.filter((q) => !q.sent);
    const kids = [];
    const current = unsent.find((q) => q.key === ui.openKey) || unsent[0];
    if (current) kids.push(questionCard(model, ui, current, unsent.indexOf(current) + 1, unsent.length));
    else {
      const k = model.counts.stopped;
      const text = `${movingLine(model.counts.moving)}${k > 0 ? `, ${k} ${Model.plural(k, 'has', 'have')} stopped` : ''}. This page will show a count the moment one stops to ask.`;
      kids.push(node('section', 'clear', '', [node('h2', '', 'Your inbox is clear'), para('', text)], { attrs: { id: 'clear' } }));
    }
    const rest = unsent.filter((q) => q !== current);
    if (rest.length > 0) {
      const heading = rest.length === 1 ? 'Then this one' : `Then these ${NUMBER_WORDS[rest.length] || rest.length}`;
      kids.push(node('section', 'next', '', [node('h2', '', heading, [], { attrs: { id: 'next-h' } }), node('ul', '', '', rest.map(nextRow))], { attrs: { id: 'next', 'aria-labelledby': 'next-h' } }));
    }
    const sent = model.questions.filter((q) => q.sent);
    if (sent.length > 0) {
      const rows = sent.map((q) => node('li', '', '', [span('', `${q.sent.label} · ${shortTitle(q)} · waiting for ${q.sent.waitsFor}`)]));
      kids.push(node('section', 'sent', '', [node('h2', '', 'Sent', [], { attrs: { id: 'sent-h' } }), node('ul', '', '', rows, { attrs: { 'aria-live': 'polite' } })], { attrs: { id: 'sent', 'aria-labelledby': 'sent-h' } }));
    }
    const fold = settledFold(model, ui);
    if (fold) kids.push(fold);
    return node('aside', 'desk', '', kids, { attrs: { id: 'desk', 'aria-label': 'Your inbox' } });
  }

  function pillNode(p) {
    const cls = { you: 'p-you', info: 'p-info', bad: 'p-bad', stall: 'p-stall', ok: 'p-ok', plain: '' }[p.tone] || '';
    return span(`pill${cls ? ` ${cls}` : ''}`, p.text);
  }

  function copyRow(text, id, ui) {
    return [span('mono', text), button('btn-quiet', ui.copied === id ? 'Copied' : 'Copy', 'copyText', { id, text })];
  }

  function stagesBlock(r) {
    const off = r.live === 'off';
    const items = Model.STAGE_NAMES.map((name, i) => {
      if (i !== r.stageIndex) return node('li', r.strip[i], name);
      let head = `${name} · for ${Model.ageText(r.minutes)}`;
      if (off) head = `${name} · stopped ${Model.agoWords(r.minutes)}`;
      else if (r.minutes === 0) head = `${name} · just started`;
      const kids = [node('b', '', head)];
      if (r.explain) kids.push(span('here', r.explain));
      return node('li', r.strip[i], '', kids);
    });
    return node('div', 'blk', '', [node('h4', '', off ? 'Where it stopped' : 'Where it is now'), node('ol', 'steps', '', items)]);
  }

  function whoBlock(r) {
    const items = r.who.map((w) =>
      node('li', '', '', [node('span', 'role', w.role, [node('small', '', w.job)]), node('span', 'doing', `"${w.text}"`, [node('em', '', w.age)])]),
    );
    return node('div', 'blk', '', [node('h4', '', r.live === 'off' ? 'Who was working on it' : 'Who is working on it'), node('ul', 'who', '', items)]);
  }

  function linksBlock(r, ui) {
    const kids = [];
    if (r.askKey !== null) kids.push(button('linkbtn in', 'Answer it (the card at the top)', 'answer', r.askKey));
    for (const l of r.links) kids.push(node('a', 'linkbtn', l.text, [], { attrs: { href: l.href } }));
    const attach = r.live === 'off' && r.attach;
    if (kids.length === 0 && !attach) return null;
    const out = [node('h4', '', 'Links')];
    if (kids.length > 0) out.push(node('div', 'links', '', kids));
    if (attach) out.push(node('div', 'copyrow', '', [node('code', '', r.attach), button('', ui.copied === `${r.key}#attach` ? 'Copied' : 'Copy', 'copyText', { id: `${r.key}#attach`, text: r.attach })]));
    return node('div', 'blk', '', out);
  }

  function techFold(r, ui) {
    const rows = [];
    for (const d of r.tech) {
      rows.push(node('dt', '', d.term));
      rows.push(d.copy ? node('dd', 'row', '', copyRow(d.text, `${r.key}#attach`, ui)) : node('dd', '', d.text));
    }
    return node('details', 'fold tech', '', [node('summary', '', 'Technical details'), node('dl', '', '', rows)], {
      open: !!(ui.openDetails && ui.openDetails[`t:${r.key}`]),
      on: { toggle: ['details', `t:${r.key}`] },
    });
  }

  function controlsBlock(r, ui) {
    const { buttons, sent } = r.controls;
    if (buttons.length === 0 && !sent) return null;
    const kids = [node('h4', '', 'Run controls')];
    if (sent) kids.push(para('', sent));
    else kids.push(node('div', 'controls', '', buttons.map((kind) => button(CONTROL_BUTTONS[kind].cls, CONTROL_BUTTONS[kind].text, 'control', { key: r.key, kind }))));
    if (ui.errors && ui.errors[r.key]) kids.push(node('p', 'err', ui.errors[r.key], [], { attrs: { role: 'alert' } }));
    return node('div', 'blk', '', kids);
  }

  function runDetail(r, ui) {
    const kids = [];
    if (r.what) kids.push(node('div', 'blk', '', [node('h4', '', "What it's for"), para('', r.what)]));
    if (r.live !== 'done') {
      kids.push(stagesBlock(r));
      if (r.next) kids.push(node('p', 'next', '', [node('b', '', r.next.label), span('', ` ${r.next.text}`)]));
    }
    kids.push(node('div', 'blk', '', [node('h4', '', 'Anything wrong?'), para(`health ${r.health.tone}`, r.health.text)]));
    const controls = controlsBlock(r, ui);
    if (controls) kids.push(controls);
    if (r.ci) kids.push(para('ci', r.ci));
    if (r.who.length > 0) kids.push(whoBlock(r));
    const links = linksBlock(r, ui);
    if (links) kids.push(links);
    kids.push(techFold(r, ui));
    return node('div', 'detail', '', kids);
  }

  function runRow(r, ui) {
    const stage = `Stage ${r.stageIndex + 1} of 6, ${r.stageTitle}${r.live === 'off' ? ', stopped' : ''}`;
    const summary = node('summary', '', '', [
      span('dot'),
      node('span', 'rt', '', (r.number === null ? [] : [span('no', `#${r.number}`)]).concat([span('', r.title)])),
      span('age', Model.ageText(r.minutes)),
      node('span', 'rnow', '', r.pills.map(pillNode).concat([span('', r.now)])),
      node('span', 'strip', '', r.strip.map((c) => node('i', c)), { attrs: { role: 'img', 'aria-label': stage } }),
      node('span', 'stg', r.stageLine, [], { attrs: { 'aria-hidden': 'true' } }),
      span('tap'),
    ]);
    return node('details', 'run', '', [summary, runDetail(r, ui)], {
      attrs: { 'data-live': r.live, 'data-group': r.group },
      open: !!(ui.openDetails && ui.openDetails[r.key]),
      on: { toggle: ['details', r.key] },
    });
  }

  function gsubNodes(g) {
    const rest = span('', g.sub);
    if (g.subBad === '') return [rest];
    const bad = span('bad', g.subBad);
    return g.sub.startsWith(' ') ? [bad, rest] : [rest, bad];
  }

  function groupNode(g, ui) {
    const set = ui.openDetails && ui.openDetails[`grp:${g.key}`];
    const body = [];
    if (g.key === 'over') {
      if (g.stopped.length > 0) {
        body.push(para('subhead bad', 'Stopped · not moving'));
        g.stopped.forEach((r) => body.push(runRow(r, ui)));
      }
      if (g.done.length > 0) {
        body.push(para('subhead', 'Done · merged, cleaning up'));
        g.done.forEach((r) => body.push(runRow(r, ui)));
      }
      if (g.stopped.length === 0 && g.done.length === 0) body.push(para('empty', 'No runs here right now.'));
    } else if (g.runs.length === 0) body.push(para('empty', 'No runs here right now.'));
    else g.runs.forEach((r) => body.push(runRow(r, ui)));
    return node('details', `grp ${g.key}`, '', [node('summary', '', '', [span('gname', g.name), span('gnum', String(g.count)), node('span', 'gsub', '', gsubNodes(g))])].concat(body), {
      attrs: { id: `g-${g.key}` },
      open: typeof set === 'boolean' ? set : g.key === 'moving',
      on: { toggle: ['details', `grp:${g.key}`] },
    });
  }

  function repoNodes(model) {
    const allShown = model.repoChips.every((c) => !c.hidden);
    const chips = [button('chip', 'All', 'allRepos', null, { 'aria-pressed': String(allShown) })].concat(
      model.repoChips.map((c) =>
        node('button', `chip${c.hidden ? ' off' : ''}`, c.repo, [node('b', '', String(c.count))], { attrs: { type: 'button', 'aria-pressed': String(!c.hidden) }, on: onClick('repo', c.repo) }),
      ),
    );
    const out = [node('div', 'chips', '', chips, { attrs: { role: 'group', 'aria-label': 'Which repos' } })];
    if (model.hiddenLine) out.push(para('hid', model.hiddenLine));
    return out;
  }

  function groupsMain(model, ui) {
    let heading = `All ${model.counts.all} runs`;
    if (model.machine !== 'all') heading = `${model.runs.shown} of ${model.runs.total} runs, on the ${model.machine}`;
    else if (model.runs.shown !== model.counts.all) heading = `${model.runs.shown} of ${model.runs.total} runs`;
    return node('main', 'runs', '', [
      node('div', 'runs-head', '', [node('h2', '', heading, [], { attrs: { id: 'shown' } }), span('small sub', 'tap a group, then a run')]),
    ].concat(repoNodes(model), model.groups.map((g) => groupNode(g, ui))), { attrs: { 'aria-label': 'Runs' } });
  }

  function agoOf(iso, model) {
    const minutes = Model.minutesSince(iso, model.nowMs);
    return minutes === null ? '' : Model.agoWords(minutes);
  }

  function messageNode(model, m) {
    const kids = [para('words', m.words), para('small sub', `to ${m.repo} on the ${m.machine} · ${agoOf(m.at, model)}`)];
    if (m.state === 'sent') kids.push(para('small sub', `Sent · waiting for the ${m.machine}`));
    else if (m.state === 'waiting') kids.push(para('small sub', 'Waiting for the supervisor to reply'));
    else for (const r of m.replies) kids.push(node('div', 'reply', '', [para('words', r.text), para('small sub', agoOf(r.at, model))]));
    return node('li', '', '', kids);
  }

  function talkFold(model, ui) {
    const { targets, messages } = model.talk;
    const hasWords = !!(ui.msg && ui.msg.trim());
    if (targets.length === 0 && messages.length === 0 && !hasWords && !(ui.errors && ui.errors.talk)) return null;
    const newest = messages[0];
    let line = 'Message the supervisor';
    if (newest && newest.replies.length === 0) line += ' · waiting for a reply';
    else if (newest) line += ` · replied ${agoOf(newest.replies[newest.replies.length - 1].at, model)}`;
    const kids = [node('summary', '', line)];
    const chosen = targets.find((t) => t.key === ui.msgTo);
    const filtered = !chosen && hasWords ? model.talk.listening.find((t) => t.key === ui.msgTo) : undefined;
    const gone = !!ui.msgTo && !chosen && !filtered && hasWords;
    const picked = chosen || filtered || (gone ? undefined : targets[0]);
    if (targets.length > (gone || filtered ? 0 : 1)) {
      kids.push(node('div', 'talk-to', '', targets.map((t) => button('', `${t.repo} · ${t.machine}`, 'talkTo', t.key, { 'aria-pressed': String(t === picked) }))));
    }
    if (picked || gone) {
      kids.push(
        node('textarea', '', '', [], {
          attrs: { id: 'msg-text', 'aria-label': 'Message the supervisor', placeholder: 'Type a message' },
          value: ui.msg || '',
          on: { input: ['typeMessage', picked ? picked.key : null] },
        }),
      );
    }
    if (picked) kids.push(node('div', 'talk-send', '', [button('btn-go', `Send to ${picked.repo} on the ${picked.machine}`, 'sendMessage', { repo: picked.repo, machine: picked.machine })]));
    if (targets.length === 0 && !filtered) kids.push(para('', TALK_NONE));
    if (gone) kids.push(node('p', 'err', TALK_GONE, [], { attrs: { role: 'alert' } }));
    if (ui.errors && ui.errors.talk) kids.push(node('p', 'err', ui.errors.talk, [], { attrs: { role: 'alert' } }));
    kids.push(para('small sub', TALK_APPROVALS));
    if (messages.length > 0) kids.push(node('ul', 'msgs', '', messages.slice(0, 3).map((m) => messageNode(model, m))));
    if (messages.length > 3) {
      kids.push(
        node('details', 'fold', '', [node('summary', '', 'Earlier messages'), node('ul', 'msgs', '', messages.slice(3).map((m) => messageNode(model, m)))], {
          open: !!(ui.openDetails && ui.openDetails.earlier),
          on: { toggle: ['details', 'earlier'] },
        }),
      );
    }
    return node('details', 'talk', '', [kids[0], node('div', 'talk-body', '', kids.slice(1))], {
      open: !!(ui.openDetails && ui.openDetails.talk),
      on: { toggle: ['details', 'talk'] },
    });
  }

  function boardScreen(model, ui) {
    const kids = [];
    kids.push(header(model, ui));
    const talk = talkFold(model, ui);
    if (talk) kids.push(talk);
    if (model.accounts.cards.length > 0) accountBand(model.accounts, ui).forEach((x) => kids.push(x));
    for (const c of model.computers) {
      if (c.lines.length > 0) kids.push(node('div', 'banner', '', c.lines.map((l) => para('', l)), { attrs: { role: 'alert' } }));
    }
    kids.push(node('div', 'split', '', [desk(model, ui), groupsMain(model, ui)]));
    return node('div', '', '', kids);
  }

  function viewTree(model, ui) {
    const view = Object.assign({ hasKey: true, machine: 'all' }, ui);
    const children = [];
    if (!view.hasKey) children.push(keyScreen(view));
    else if (model.state === 'loading') children.push(loadingScreen(view));
    else if (model.state === 'empty') children.push(...[talkFold(model, view), emptyScreen(model)].filter(Boolean));
    else children.push(boardScreen(model, view));
    if (view.hasKey && view.toast) children.push(node('div', 'toast', view.toast, [], { attrs: { id: 'toast', role: 'status' } }));
    return node('div', '', '', children, { attrs: { id: 'board' } });
  }

  function mount(parent, tree, actions, doc) {
    const d = doc || document;
    const isLink = tree.tag === 'a';
    const href = tree.attrs && tree.attrs.href;
    const safe = isLink && typeof href === 'string' && SAFE_LINK.test(href);
    const el = d.createElement(isLink && !safe ? 'span' : tree.tag);
    if (tree.cls) el.setAttribute('class', tree.cls);
    if (tree.text) el.textContent = tree.text;
    for (const name of Object.keys(tree.attrs || {})) {
      const value = tree.attrs[name];
      if (!ALLOWED_ATTRS.test(name) || name === 'class' || name === 'href') continue;
      if (name === 'src' && !/^blob:/.test(String(value))) continue;
      if (BOOLEAN_ATTRS.includes(name)) {
        if (value) el.setAttribute(name, '');
      } else el.setAttribute(name, String(value));
    }
    if (safe) {
      el.setAttribute('href', href);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
    if (typeof tree.value === 'string') el.value = tree.value;
    if (typeof tree.open === 'boolean') el.open = tree.open;
    if (typeof tree.width === 'number') el.style.width = `${Math.max(0, Math.min(100, tree.width))}%`;
    for (const kid of tree.kids || []) mount(el, kid, actions, d);
    for (const name of Object.keys(tree.on || {})) {
      if (!EVENTS.includes(name)) continue;
      const [action, payload] = tree.on[name];
      el.addEventListener(name, (event) => {
        if (actions && typeof actions[action] === 'function') actions[action](payload, event);
      });
    }
    parent.appendChild(el);
    return el;
  }

  function normalizeBoard(machine, parsed, nowMs) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { version: 1, machine, at: new Date(nowMs).toISOString(), error: 'the board file did not parse', workerList: 'unread', runs: [], inbox: [], accounts: null, settled: [] };
    }
    return Object.assign({}, parsed, {
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
      inbox: Array.isArray(parsed.inbox) ? parsed.inbox : [],
      error: parsed.error === undefined ? null : parsed.error,
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : null,
      settled: Array.isArray(parsed.settled) ? parsed.settled : [],
      supervisors: Array.isArray(parsed.supervisors) ? parsed.supervisors : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    });
  }

  function createApp({ window, document, storage, fetch, config, now }) {
    const url = new URL(window.location.href);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    const fake = local && url.searchParams.get('fake') === '1';
    const apiConfig = Object.assign({}, config, { apiBase: fake ? url.origin : config.apiBase });
    const state = {
      api: null,
      sha: null,
      boards: null,
      pending: [],
      sentHere: [],
      seen: null,
      timer: null,
      lastTree: null,
      model: null,
      sending: new Set(),
      unsent: null,
      tapped: new Map(),
      deferred: false,
      registration: null,
      senderKey: null,
      senderRead: false,
      alertsBusy: false,
      alertsOwed: false,
      scrollKey: url.searchParams.get('open'),
    };
    const nav = window.navigator || {};
    const pushSupported = !!(nav.serviceWorker && window.PushManager);
    const ui = {
      hasKey: false,
      keyAlert: null,
      machine: 'all',
      openKey: state.scrollKey,
      alerts: { state: null, message: null, error: false },
      confirm: {},
      typedOpen: {},
      typed: {},
      picks: {},
      errors: {},
      toast: null,
      copied: null,
      openDetails: {},
      updatedAt: null,
      toolsLine: null,
      pictures: {},
      msg: '',
      msgTo: null,
      hidden: [],
      pollSeconds: Math.round(config.pollMs / 1000),
    };
    const pictureShas = {};
    let focusId = null;
    let toastTimer = null;
    let copiedTimer = null;

    const readKey = () => {
      const k = storage.getItem(config.keyName);
      return k && k.trim() ? k.trim() : null;
    };

    function buildApi() {
      const key = readKey();
      state.api = key ? Api.createApi({ key, fetch, config: apiConfig }) : null;
      ui.hasKey = !!key;
    }

    function currentModel() {
      return Model.mergeBoards({
        boards: state.boards,
        pending: state.pending,
        sentHere: state.sentHere,
        machine: ui.machine,
        hidden: ui.hidden,
        nowMs: now(),
        seen: state.seen,
        staleMs: config.staleMs,
        switchShownMs: config.switchShownMs,
      });
    }

    function currentQuestion(model) {
      const unsent = model.questions.filter((q) => !q.sent);
      return unsent.find((q) => q.key === ui.openKey) || unsent[0] || null;
    }

    function dropStaleTapErrors(model) {
      for (const [key, kind] of state.tapped) {
        const run = model.allRuns.find((r) => r.key === key);
        if (ui.errors[key] && (!run || !run.controls.buttons.includes(kind))) delete ui.errors[key];
      }
    }

    function draw(force) {
      const model = currentModel();
      state.model = model;
      dropStaleTapErrors(model);
      loadPictures(model);
      const tree = viewTree(model, ui);
      const json = JSON.stringify(tree);
      document.title = ui.hasKey && model.count > 0 ? `(${model.count}) Crew board` : 'Crew board';
      if (json === state.lastTree) {
        scrollToAlerted(model);
        return;
      }
      const active = document.activeElement;
      if (!force && active && /^(typed-\d+|msg-text)$/.test(active.id || '')) {
        state.deferred = true;
        return;
      }
      state.deferred = false;
      state.lastTree = json;
      const keepId = focusId || (active && active.id) || null;
      focusId = null;
      const rootEl = document.getElementById('app');
      const column = document.getElementById('desk');
      const scrolled = column ? column.scrollTop : null;
      rootEl.textContent = '';
      mount(rootEl, tree, actions, document);
      const redrawn = document.getElementById('desk');
      if (redrawn && scrolled !== null) redrawn.scrollTop = scrolled;
      if (keepId) {
        const target = document.getElementById(keepId);
        if (target && typeof target.focus === 'function') {
          target.focus();
          if (typeof target.setSelectionRange === 'function' && typeof target.value === 'string') target.setSelectionRange(target.value.length, target.value.length);
        }
      }
      scrollToAlerted(model);
    }

    function scrollToAlerted(model) {
      if (!state.scrollKey) return;
      const q = currentQuestion(model);
      if (q && q.key === state.scrollKey) {
        state.scrollKey = null;
        scrollToTarget('now-card');
      }
    }

    async function loadPictures(model) {
      const q = currentQuestion(model);
      if (!q || !state.api || !state.sha) return;
      for (const p of q.pictures || []) {
        if (!p.file) continue;
        const path = `machines/${q.machine}/${p.file}`;
        if (pictureShas[path] === state.sha) continue;
        pictureShas[path] = state.sha;
        if (!ui.pictures[path]) ui.pictures[path] = 'loading';
        let result;
        try {
          const blob = await state.api.readBlob(path, state.sha);
          result = blob === null ? 'missing' : window.URL.createObjectURL(blob);
        } catch (e) {
          result = 'missing';
        }
        const old = ui.pictures[path];
        if (typeof old === 'string' && old !== 'loading' && old !== 'missing') window.URL.revokeObjectURL(old);
        ui.pictures[path] = result;
        draw();
      }
    }

    function saveSeen() {
      if (!state.boards) return;
      storage.setItem(config.seenName, JSON.stringify(Model.seenSnapshot(currentModel(), now())));
    }

    function setHidden(repos) {
      ui.hidden = repos;
      storage.setItem(config.hiddenName, JSON.stringify(repos));
    }

    function schedule() {
      if (state.timer !== null) window.clearTimeout(state.timer);
      state.timer = null;
      if (!state.api) return;
      const wait = document.visibilityState === 'hidden' ? config.hiddenPollMs : config.pollMs;
      state.timer = window.setTimeout(() => {
        state.timer = null;
        tick();
      }, wait);
    }

    function refuseKey(message) {
      if (state.timer !== null) window.clearTimeout(state.timer);
      state.timer = null;
      storage.removeItem(config.keyName);
      state.api = null;
      state.sha = null;
      state.boards = null;
      ui.hasKey = false;
      ui.keyAlert = message || 'GitHub did not accept this key. Make a new one and paste it again.';
      draw(true);
    }

    async function readBoards(sha) {
      const boards = {};
      for (const m of config.machines) {
        const text = await state.api.readText(`machines/${m}/board.json`, sha);
        if (text === null) boards[m] = null;
        else {
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch (e) {
            parsed = null;
          }
          boards[m] = normalizeBoard(m, parsed, now());
        }
      }
      const pending = [];
      for (const m of config.machines) {
        const files = await state.api.list(`answers/${m}`, sha);
        for (const f of files) {
          if (!f.name.endsWith('.json')) continue;
          const text = await state.api.readText(f.path, sha);
          if (text === null) continue;
          let record = null;
          try {
            record = JSON.parse(text);
          } catch (e) {
            record = null;
          }
          if (record && typeof record.item === 'string') {
            const entry = { machine: m, item: record.item, label: typeof record.label === 'string' ? record.label : 'your answer', kind: record.kind };
            if (record.kind === 'message' && typeof record.id === 'string' && typeof record.repo === 'string' && typeof record.words === 'string') {
              Object.assign(entry, { id: record.id, repo: record.repo, words: record.words, at: record.at });
            }
            pending.push(entry);
          }
        }
      }
      return { boards, pending };
    }

    async function tick() {
      if (!state.api) return;
      let reread = false;
      try {
        const sha = await state.api.head();
        if (sha !== state.sha || state.boards === null) {
          const read = await readBoards(sha);
          if (pushSupported) {
            state.senderKey = senderKeyOf(await state.api.readText(config.senderPath, sha));
            state.senderRead = true;
          }
          reread = true;
          state.boards = read.boards;
          state.pending = read.pending;
          state.sentHere = Model.settleSent(state.sentHere, read.pending, read.boards);
          state.sha = sha;
        }
        ui.updatedAt = now();
        ui.toolsLine = null;
        draw();
      } catch (e) {
        if (e && e.kind === 'key') {
          refuseKey();
          return;
        }
        if (e && e.kind === 'branch' && state.sha === null) {
          refuseKey(`GitHub could not find ${config.owner}/${config.repo} with this key. Make a key for that repository and paste it again.`);
          return;
        }
        ui.toolsLine = `Could not reach GitHub at ${Model.clockText(now())}; trying again.`;
        draw();
      }
      schedule();
      if (reread || state.alertsOwed) await checkAlerts();
    }

    function senderKeyOf(text) {
      try {
        const kept = JSON.parse(text);
        return kept && typeof kept.publicKey === 'string' ? kept.publicKey : null;
      } catch (e) {
        return null;
      }
    }

    function base64UrlOf(buffer) {
      return btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function bytesOf(text) {
      return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    }

    async function phonePath(endpoint) {
      const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      return `${config.devicesPath}/${hex.slice(0, 16)}.json`;
    }

    async function registerPhone(subscription) {
      const { endpoint, keys } = subscription.toJSON();
      return state.api.createFile(await phonePath(endpoint), { endpoint, keys, at: new Date(now()).toISOString() });
    }

    const blocked = () => !!(window.Notification && window.Notification.permission === 'denied');

    function setAlerts(next) {
      ui.alerts.state = next;
      if (next === 'on') ui.alerts.message = null;
      draw();
    }

    function tellAlerts(message, error) {
      ui.alerts.message = message;
      ui.alerts.error = error;
      draw(true);
    }

    function writeFailed(result) {
      if (result.keyRefused) {
        refuseKey();
        return;
      }
      tellAlerts(result.status === 0 ? 'Not sent: GitHub could not be reached. Try again.' : `Not sent: GitHub answered ${result.status}. Try again.`, true);
    }

    async function checkAlerts() {
      const registration = state.registration;
      if (!registration || !state.api || !state.senderRead) return;
      state.alertsOwed = false;
      try {
        if (blocked()) {
          setAlerts('blocked');
          return;
        }
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          setAlerts('off');
          return;
        }
        const usedKey = subscription.options && subscription.options.applicationServerKey;
        if (!usedKey || base64UrlOf(usedKey) !== state.senderKey) {
          await subscription.unsubscribe().catch(() => false);
          setAlerts('off');
          return;
        }
        if ((await state.api.readText(await phonePath(subscription.endpoint), state.sha)) !== null) {
          setAlerts('on');
          return;
        }
        const result = await registerPhone(subscription);
        if (result.keyRefused) refuseKey();
        else setAlerts(result.ok ? 'on' : 'off');
      } catch (e) {
        state.alertsOwed = true;
      }
    }

    async function makeSender() {
      const subtle = window.crypto.subtle;
      const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const publicKey = base64UrlOf(await subtle.exportKey('raw', pair.publicKey));
      const privateKey = await subtle.exportKey('jwk', pair.privateKey);
      const result = await state.api.createFile(config.senderPath, { publicKey, privateKey });
      if (!result.ok) {
        writeFailed(result);
        return;
      }
      state.senderKey = result.existing ? senderKeyOf(result.existing) : publicKey;
      tellAlerts(ALERTS_FIRST, false);
    }

    async function subscribePhone() {
      let subscription;
      try {
        subscription = await state.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(state.senderKey) });
      } catch (e) {
        if (blocked()) setAlerts('blocked');
        else tellAlerts(ALERTS_NOT_ON, true);
        return;
      }
      const result = await registerPhone(subscription);
      if (result.ok) setAlerts('on');
      else writeFailed(result);
    }

    async function turnOnAlerts() {
      if (state.alertsBusy || !state.api || !state.registration) return;
      state.alertsBusy = true;
      ui.alerts.message = null;
      try {
        await (state.senderKey ? subscribePhone() : makeSender());
      } finally {
        state.alertsBusy = false;
      }
    }

    function openAlerted(event) {
      const open = event && event.data && event.data.open;
      if (typeof open !== 'string') return undefined;
      ui.openKey = open;
      state.scrollKey = open;
      if (ui.machine !== 'all' && !open.endsWith(`@${ui.machine}`)) ui.machine = 'all';
      draw(true);
      return tick();
    }

    function setUpAlerts() {
      if (!pushSupported) {
        const agent = String(nav.userAgent || '');
        const apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && nav.maxTouchPoints > 1);
        ui.alerts.state = apple ? 'ios' : 'none';
        return Promise.resolve();
      }
      if (blocked()) ui.alerts.state = 'blocked';
      const worker = nav.serviceWorker;
      worker.addEventListener('message', openAlerted);
      return worker
        .register('sw.js')
        .then(() => worker.ready)
        .then(
          (registration) => {
            state.registration = registration;
            return checkAlerts();
          },
          () => setAlerts('none'),
        );
    }

    function hex4() {
      const bytes = new Uint8Array(2);
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    function showToast(text) {
      ui.toast = text;
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => {
        ui.toast = null;
        toastTimer = null;
        draw();
      }, TOAST_MS);
    }

    function questionOf(key) {
      return state.model ? state.model.questions.find((q) => q.key === key) || state.model.settled.find((p) => p.key === key) : null;
    }

    async function press(key, pressed) {
      const q = questionOf(key);
      if (!q || !state.api) return;
      if (state.sending.has(key)) return;
      const built = Model.buildAnswer(q, q.machine, pressed, new Date(now()), hex4());
      if (built.error) {
        ui.errors[key] = built.error;
        draw(true);
        return;
      }
      state.sending.add(key);
      let result;
      try {
        result = await state.api.writeAnswer(q.machine, built.record);
      } finally {
        state.sending.delete(key);
      }
      if (result.ok) {
        state.sentHere.push({ machine: q.machine, item: q.item, kind: built.record.kind, label: built.record.label, at: built.record.at, seenOnBranch: false });
        delete ui.confirm[key];
        delete ui.typedOpen[key];
        delete ui.typed[key];
        delete ui.picks[key];
        delete ui.errors[key];
        if (ui.openKey === key && q.kind !== 'overturn') ui.openKey = null;
        showToast(`Sent "${built.record.label}".`);
        draw(true);
        return;
      }
      if (result.keyRefused) {
        refuseKey();
        return;
      }
      if (q.kind !== 'overturn') ui.openKey = key;
      ui.errors[key] = result.status === 0 ? 'Not sent: GitHub could not be reached. Try again.' : `Not sent: GitHub answered ${result.status}. Try again.`;
      draw(true);
    }

    async function sendTap(key, machine, built, repeated) {
      if (built.error) {
        ui.errors[key] = built.error;
        draw(true);
        return;
      }
      state.sending.add(key);
      let result;
      try {
        result = await state.api.writeAnswer(machine, built.record);
      } finally {
        state.sending.delete(key);
      }
      if (result.ok || (repeated && result.status === 422)) {
        const entry = { machine, item: built.record.item, kind: built.record.kind, label: built.record.label, at: built.record.at, seenOnBranch: false };
        if (built.record.kind === 'message') Object.assign(entry, { id: built.record.id, repo: built.record.repo, words: built.record.words });
        state.sentHere.push(entry);
        delete ui.errors[key];
        showToast(`Sent "${built.record.label}".`);
        draw(true);
        return true;
      }
      if (result.keyRefused) {
        refuseKey();
        return;
      }
      ui.errors[key] = result.status === 0 ? 'Not sent: GitHub could not be reached. Try again.' : `Not sent: GitHub answered ${result.status}. Try again.`;
      draw(true);
    }

    async function pauseRun(key) {
      const q = questionOf(key);
      if (!q || !state.api || state.sending.has(key)) return;
      await sendTap(key, q.machine, Model.buildPause(q, q.machine, new Date(now()), hex4()));
    }

    async function controlRun(key, kind) {
      const run = state.model ? state.model.allRuns.find((r) => r.key === key) : null;
      if (!run || !state.api || state.sending.has(key)) return;
      state.tapped.set(key, kind);
      await sendTap(key, run.machine, Model.buildControl(run, kind, new Date(now()), hex4()));
    }

    async function sendMessage(named) {
      if (!state.api || state.sending.has('talk')) return;
      const target = currentModel().talk.listening.find((t) => t.repo === named.repo && t.machine === named.machine);
      if (!target) {
        ui.msgTo = `${named.repo}@${named.machine}`;
        draw(true);
        return;
      }
      const typed = ui.msg;
      const kept = state.unsent;
      const answered = !!kept && ((state.boards[kept.for] && state.boards[kept.for].messages) || []).some((m) => m.id === kept.id && (m.replies || []).length > 0);
      const repeated = !!kept && !answered && kept.words === String(typed).trim() && kept.repo === target.repo && kept.for === target.machine;
      const built = repeated ? { record: kept } : Model.buildMessage(target, typed, new Date(now()), hex4());
      const sent = await sendTap('talk', target.machine, built, repeated);
      state.unsent = !sent && built.record && String(ui.msg).trim() === built.record.words ? built.record : null;
      if (sent && ui.msg === typed) {
        ui.msg = '';
        draw(true);
      }
    }

    function typedId(key) {
      const q = questionOf(key);
      return q ? inputIdOf(state.model, q) : null;
    }

    function scrollToTarget(id) {
      const el = document.getElementById(id);
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
    }

    const actions = {
      openGroup(key) {
        if (key === 'over' && state.model) {
          const stopped = new Set(state.model.allRuns.filter((r) => r.live === 'off' && (ui.machine === 'all' || r.machine === ui.machine)).map((r) => r.repo));
          const left = ui.hidden.filter((repo) => !stopped.has(repo));
          if (left.length !== ui.hidden.length) setHidden(left);
        }
        ui.openDetails[`grp:${key}`] = true;
        draw(true);
        scrollToTarget(`g-${key}`);
      },
      answer(key) {
        ui.openKey = key;
        state.scrollKey = null;
        draw(true);
        scrollToTarget('now-card');
      },
      submitKey(_, event) {
        if (event && event.preventDefault) event.preventDefault();
        const input = document.getElementById('keyIn');
        const value = input ? String(input.value).trim() : '';
        if (!value) {
          ui.keyAlert = 'Enter a key first.';
          state.lastTree = null;
          draw(true);
          return;
        }
        input.value = '';
        storage.setItem(config.keyName, value);
        ui.keyAlert = null;
        buildApi();
        state.lastTree = null;
        draw(true);
        tick();
      },
      repo(name) {
        setHidden(ui.hidden.includes(name) ? ui.hidden.filter((r) => r !== name) : ui.hidden.concat(name));
        draw(true);
      },
      allRepos() {
        setHidden([]);
        draw(true);
      },
      machine(value) {
        ui.machine = value;
        draw(true);
      },
      press(payload) {
        return press(payload.key, payload.press);
      },
      pause(key) {
        return pauseRun(key);
      },
      control(payload) {
        return controlRun(payload.key, payload.kind);
      },
      turnOnAlerts() {
        return turnOnAlerts();
      },
      talkTo(key) {
        ui.msgTo = key;
        delete ui.errors.talk;
        draw(true);
      },
      typeMessage(key, event) {
        if (key && (!ui.msgTo || !(ui.msg && ui.msg.trim()))) ui.msgTo = key;
        ui.msg = event && event.target ? event.target.value : '';
        if (state.unsent && ui.msg.trim() !== state.unsent.words) state.unsent = null;
        if (ui.errors.talk) {
          delete ui.errors.talk;
          draw();
        }
      },
      sendMessage(named) {
        return sendMessage(named);
      },
      open(payload) {
        ui.openKey = payload.key;
        state.scrollKey = null;
        if (payload.mode === 'change') {
          ui.typedOpen[payload.key] = true;
          focusId = typedId(payload.key);
        }
        if (payload.mode === 'stop') ui.confirm[payload.key] = true;
        draw(true);
      },
      openChange(key) {
        ui.typedOpen[key] = true;
        focusId = typedId(key);
        draw(true);
      },
      openStop(key) {
        ui.confirm[key] = true;
        draw(true);
      },
      keep(key) {
        delete ui.confirm[key];
        draw(true);
      },
      toggle(payload) {
        const picks = ui.picks[payload.key] || {};
        picks[payload.group] = picks[payload.group] === payload.letter ? undefined : payload.letter;
        ui.picks[payload.key] = picks;
        delete ui.errors[payload.key];
        draw(true);
      },
      sendPicks(key) {
        const q = questionOf(key);
        if (!q) return;
        const picks = ui.picks[key] || {};
        if (q.groups.some((_, gi) => !picks[gi])) {
          ui.errors[key] = 'Pick one option for each question.';
          draw(true);
          return;
        }
        return press(key, { pick: q.groups.map((g, gi) => `${groupName(g, gi)} ${picks[gi]}`).join(', ') });
      },
      type(key, event) {
        ui.typed[key] = event && event.target ? event.target.value : '';
        if (ui.errors[key]) {
          delete ui.errors[key];
          draw();
        }
      },
      typedKey(key, event) {
        if (event && event.key === 'Enter') return actions.sendTyped(key);
      },
      sendTyped(key) {
        const q = questionOf(key);
        if (!q) return;
        const words = ui.typed[key] || '';
        return press(key, isGate(q) ? { pick: 'change', words } : { words });
      },
      details(key, event) {
        ui.openDetails[key] = !!(event && event.target && event.target.open);
      },
      copyText(payload) {
        const done = () => {
          ui.copied = payload.id;
          draw(true);
          if (copiedTimer !== null) window.clearTimeout(copiedTimer);
          copiedTimer = window.setTimeout(() => {
            ui.copied = null;
            copiedTimer = null;
            draw();
          }, COPIED_MS);
        };
        const clip = window.navigator && window.navigator.clipboard;
        if (clip && typeof clip.writeText === 'function') return clip.writeText(payload.text).then(done, () => undefined);
      },
    };

    function start() {
      buildApi();
      try {
        state.seen = JSON.parse(storage.getItem(config.seenName));
      } catch (e) {
        state.seen = null;
      }
      try {
        const saved = JSON.parse(storage.getItem(config.hiddenName));
        if (Array.isArray(saved)) ui.hidden = saved;
      } catch (e) {
        ui.hidden = [];
      }
      window.addEventListener('pagehide', saveSeen);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') saveSeen();
        schedule();
      });
      const ready = setUpAlerts();
      draw();
      return Promise.all([state.api ? tick() : null, ready]);
    }

    return { start, tick, draw, press, actions, ui, state, apiBase: apiConfig.apiBase };
  }

  if (!inNode && typeof document !== 'undefined' && document.getElementById('app') && globalThis.BoardConfig) {
    createApp({
      window,
      document,
      storage: window.localStorage,
      fetch: (...args) => window.fetch(...args),
      config: globalThis.BoardConfig,
      now: () => Date.now(),
    }).start();
  }

  return { viewTree, mount, createApp, questionTitle };
});
