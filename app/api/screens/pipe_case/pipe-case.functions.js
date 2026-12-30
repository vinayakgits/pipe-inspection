// What a pipe inspection does: its photo is checked by the photo program, a person answers the
// marks, and the case is closed. Named in the screens of this folder and of ../pipe_mark.
var { register } = require('@xeplr/actions');
var factory = require('@xeplr/factory');
var model = require('../../functions/pipeModel');

var SHAPE = { round: 'Round pipe', square: 'Square tube', rect: 'Rectangle tube' };
// Worked out by the app. What a browser sends for these is never used.
var RESULTS = ['status', 'checkState', 'checkNote', 'mainShape', 'checkedShape', 'checkedWith', 'sizeNote', 'plainPhoto', 'imageWidth', 'imageHeight', 'markedPhoto', 'createdByName', 'closedByName', 'closedAt', 'total', 'redLeft', 'redCount', 'greenCount'];

// Raise it when the photo program's rules change: a pending case is then checked again on its next Save.
var RULES = 2;
var SIZE_LIMIT = 10;   // % of size difference that is red, when the form does not say

/** The form's size limit in %, or null when size is not to be checked. */
function sizeLimit(c) { return c.sizeCheck === 'off' ? null : Number(c.sizeCheck) || SIZE_LIMIT; }
function targetSize(c) { return Number(c.targetSize) > 0 ? Number(c.targetSize) : null; }
/** Everything a check depends on besides the photo, as text. */
function checkKey(c) { return [RULES, c.expectedShape || '', sizeLimit(c) || 'off', targetSize(c) || ''].join('|'); }

function person(user) { return (user && (user.name || user.fullName || user.email)) || ''; }
function when(d) { return d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
function cases(user) { return factory.table('pipe_cases', { user: user }); }
function marks(user) { return factory.table('pipe_marks', { user: user }); }

/** The case's counts, from its marks as they are now. */
async function count(caseId) {
  var all = await marks().where({ caseId: caseId });
  var red = all.filter(function(m) { return m.colour === 'red'; });
  return { total: all.length, redCount: red.length, greenCount: all.length - red.length, redLeft: red.filter(function(m) { return !m.answer; }).length };
}

register({
  name: 'keepCaseResults',
  event: 'beforeSave',
  description: 'A photo is needed; a closed case cannot be changed; an empty name becomes the date and time; results are never taken from the browser. A new photo, expected shape or size setting is checked again.',
  execute: function(ctx) {
    var v = Object.assign({}, ctx.values);
    var prev = ctx.isNew ? {} : (ctx.previous || {});
    if (prev.status === 'closed') ctx.reject('This case is closed and cannot be changed');
    if (!v.photo) ctx.reject('Take a photo first: press Next');
    RESULTS.forEach(function(k) { v[k] = prev[k] === undefined ? null : prev[k]; });
    if (ctx.isNew) { v.status = 'pending'; v.createdByName = person(ctx.user); }
    if (ctx.isNew || v.photo !== prev.photo || checkKey(v) !== prev.checkedWith || prev.checkState !== 'done') {
      Object.assign(v, { checkState: 'checking', checkNote: null, mainShape: null, checkedShape: v.expectedShape || null, checkedWith: checkKey(v), sizeNote: null, plainPhoto: null, imageWidth: null, imageHeight: null, markedPhoto: null, total: 0, redLeft: 0, redCount: 0, greenCount: 0 });
    }
    if (!String(v.name || '').trim()) v.name = 'Inspection ' + when(new Date());
    return v;
  }
});

register({
  name: 'checkCasePhoto',
  event: 'afterSave',
  description: 'Runs the photo program on a photo that is not checked yet and keeps its marks and the marked photo.',
  execute: async function(ctx) {
    var c = ctx.result || {};
    if (c.checkState !== 'checking') return;
    try {
      var out = await model.check(c.photo, { expected: c.checkedShape || null, sizeLimit: sizeLimit(c), targetSize: targetSize(c) });
      // Answers given for an earlier photo or expected shape do not belong to this check.
      await marks(ctx.user).where({ caseId: c.id }).del();
      var rows = out.result.marks.map(function(m) {
        return { caseId: c.id, number: m.number, shape: m.shape, colour: m.colour, firstColour: m.colour, reason: m.reason, sizePercent: m.sizePercent, locked: false,
          crop: out.crops[m.number], cx: m.cx, cy: m.cy, width: m.width, height: m.height, angle: m.angle, visiblePercent: m.visiblePercent, score: m.score };
      });
      if (rows.length) await marks(ctx.user).insert(rows);
      await cases(ctx.user).where({ id: c.id }).update(Object.assign({ checkState: 'done', mainShape: out.result.mainShape, markedPhoto: out.marked, plainPhoto: out.plain,
        imageWidth: out.result.imageSize[0], imageHeight: out.result.imageSize[1], sizeNote: sizeLimit(c) ? out.result.sizeNote : 'Size was not checked: it is switched off in the form.',
        checkNote: rows.length ? null : 'No pipe was found in this photo. Please take another one.' }, await count(c.id)));
    } catch (err) {
      console.error('[pipe case] ' + c.id + ':', err);
      await cases(ctx.user).where({ id: c.id }).update({ checkState: 'failed', checkNote: 'The photo could not be checked: ' + String(err.message || err).slice(0, 150) });
    }
  }
});

register({
  name: 'keepClosedCase',
  event: 'beforeDelete',
  description: 'A closed case cannot be deleted.',
  execute: function(ctx) { if ((ctx.previous || {}).status === 'closed') ctx.reject('A closed case cannot be deleted'); }
});

function next(c) {
  if (c.status === 'closed') return 'Closed by ' + (c.closedByName || 'unknown') + ', ' + when(c.closedAt);
  if (c.checkState === 'failed') return c.checkNote;
  if (c.checkState !== 'done') return 'The photo is being checked. Open this case again in a minute.';
  if (!Number(c.total)) return c.checkNote;
  if (Number(c.redLeft)) return 'Next: answer the red pipes in the list below. ' + c.redLeft + ' left. If all of them are right, press "All reds are correct".';
  return 'Next: look over the green pipes in the photo. If one is wrong, open it from the list. Then close the case.';
}

/** The photo shows mostly another shape than the form says: the form or the photo may be wrong. */
function mismatch(c) {
  if (c.checkState !== 'done' || !c.checkedShape || !c.mainShape || c.mainShape === c.checkedShape) return [];
  return [{ title: 'The photo does not match the form', rows: [
    { label: 'You expected', text: SHAPE[c.checkedShape] },
    { label: 'Most in the photo', text: SHAPE[c.mainShape], tone: 'danger' },
    { label: 'What to do', text: c.status === 'closed' ? '' : 'Wrong shape chosen or wrong photo? Press "Change details or photo" below. If the pipes really are wrong, answer the reds.' }
  ] }];
}

register({
  name: 'caseSummary',
  event: 'recordDetails',
  description: 'The case at a glance: pending or closed, how many red and green, what to do next, and a warning when the photo does not match the form.',
  execute: function(ctx) {
    var c = ctx.record || {};
    var closed = c.status === 'closed';
    var badges = [{ text: closed ? 'Closed' : 'Pending', tone: closed ? 'success' : 'warning' }];
    if (Number(c.total)) badges.push({ text: 'Red ' + c.redCount, tone: 'danger' }, { text: 'Green ' + c.greenCount, tone: 'success' });
    return { sections: [{ kind: 'header', title: c.name, badges: badges, sub: next(c) }].concat(mismatch(c)) };
  }
});

register({
  name: 'caseFacts',
  event: 'recordDetails',
  description: 'What was typed in the form, and who made the case.',
  execute: function(ctx) {
    var c = ctx.record || {};
    return { sections: [
      { rows: [
        { label: 'Location', text: c.location },
        { label: 'Expected shape', text: SHAPE[c.expectedShape] },
        { label: 'Most common shape in the photo', text: SHAPE[c.mainShape] },
        { label: 'Target size', text: c.targetSize === null || c.targetSize === undefined || c.targetSize === '' ? null : c.targetSize + ' mm' },
        { label: 'Size check', text: c.checkState === 'done' ? c.sizeNote || 'Red from ' + sizeLimit(c) + '% bigger or smaller than the others' : '' },
        { label: 'Notes', text: c.notes },
        { label: 'Made by', text: [c.createdByName, when(c.recordCreatedDate)].filter(Boolean).join(', ') }
      ] }
    ] };
  }
});

register({
  name: 'casePicture',
  event: 'listRows',
  description: 'The marked photo of the case, as one card.',
  execute: function(ctx) {
    var c = ctx.record || {};
    var src = model.picture(c.markedPhoto);
    var legend = c.checkedShape ? 'Green = ' + SHAPE[c.checkedShape].toLowerCase() + ' of the same size, red = another shape or size' : 'Green = same as most, red = another shape or size';
    return { rows: src ? [{ id: ctx.record.id, title: 'Marked photo', photo: [{ src: src, name: legend }] }] : [] };
  }
});

register({
  name: 'phonePhoto',
  event: 'listRows',
  description: 'For the phone app: the photo without marks, its size in pixels, and what to tell the person.',
  execute: function(ctx) {
    var c = ctx.record;
    if (!c) return { rows: [] };
    var wrongPhoto = mismatch(c).length ? 'You expected ' + SHAPE[c.checkedShape].toLowerCase() + ', but most in this photo are ' + SHAPE[c.mainShape].toLowerCase() + '. Check the form or the photo.' : '';
    return { rows: [{ id: c.id, src: model.picture(c.plainPhoto) || model.picture(c.markedPhoto), canTap: Boolean(c.plainPhoto), width: Number(c.imageWidth) || 0, height: Number(c.imageHeight) || 0,
      next: next(c), warning: wrongPhoto, sizeNote: c.sizeNote || '' }] };
  }
});

register({
  name: 'phoneMarks',
  event: 'listRows',
  description: 'For the phone app: every mark with its place in the photo, in photo pixels.',
  execute: async function(ctx) {
    var all = ctx.id ? await marks().where({ caseId: ctx.id }).orderBy('number') : [];
    return { rows: all.map(function(m) {
      return { id: m.id, number: Number(m.number), shape: m.shape, shapeText: SHAPE[m.shape], colour: m.colour, firstColour: m.firstColour, reason: m.reason, answer: m.answer || '',
        cx: Number(m.cx), cy: Number(m.cy), width: Number(m.width), height: Number(m.height), angle: Number(m.angle) };
    }) };
  }
});

register({
  name: 'caseMarks',
  event: 'listRows',
  description: 'The pipes of the case, each with its own small picture; red ones not answered yet first, then the other reds.',
  execute: async function(ctx) {
    var all = ctx.id ? await marks().where({ caseId: ctx.id }).orderBy('number') : [];
    var place = function(m) { return m.colour !== 'red' ? 2 : m.answer ? 1 : 0; };
    all.sort(function(a, b) { return place(a) - place(b) || a.number - b.number; });
    var is = {
      red: function(m) { return m.colour === 'red'; },
      green: function(m) { return m.colour === 'green'; },
      wrong: function(m) { return m.answer === 'wrong'; },
      all: function() { return true; }
    };
    var counts = {};
    Object.keys(is).forEach(function(k) { counts[k] = all.filter(is[k]).length; });
    return { counts: counts, rows: all.filter(is[ctx.query.filter] || is.all).map(function(m) {
      var src = model.picture(m.crop);
      return { id: m.id, number: Number(m.number), numberText: String(m.number), shapeText: SHAPE[m.shape], crop: src ? [{ src: src, name: 'Pipe ' + m.number }] : [],
        colour: m.colour, colourText: m.colour === 'red' ? 'Red' : 'Green', colourTone: m.colour === 'red' ? 'danger' : 'success',
        answer: m.answer || '', answerText: m.answer === 'wrong' ? 'Wrong' : m.answer === 'correct' ? 'Correct' : 'Not answered', answerTone: m.answer ? 'info' : 'muted' };
    }) };
  }
});

register({
  name: 'caseList',
  event: 'listRows',
  description: 'Every inspection, newest first.',
  execute: async function(ctx) {
    var q = String(ctx.query.q || '').trim().toLowerCase();
    var all = (await cases().orderBy('recordCreatedDate', 'desc')).filter(function(c) {
      return !q || (String(c.name || '') + ' ' + String(c.location || '')).toLowerCase().indexOf(q) !== -1;
    });
    var only = function(s) { return all.filter(function(c) { return c.status === s; }); };
    var rows = ctx.query.filter === 'pending' || ctx.query.filter === 'closed' ? only(ctx.query.filter) : all;
    return { counts: { all: all.length, pending: only('pending').length, closed: only('closed').length }, rows: rows.map(function(c) {
      var closed = c.status === 'closed';
      return { id: c.id, name: c.name, createdAt: c.recordCreatedDate, whenText: [c.location, when(c.recordCreatedDate)].filter(Boolean).join(' · '),
        status: c.status, statusText: closed ? 'Closed' : 'Pending', statusTone: closed ? 'success' : 'warning', redCount: Number(c.redCount) || 0,
        resultText: c.checkState === 'failed' ? 'Photo not checked' : c.checkState !== 'done' ? 'Checking photo' : c.redCount + ' red, ' + c.greenCount + ' green' };
    }) };
  }
});

register({
  name: 'markPicture',
  event: 'listRows',
  description: 'One pipe, large, with the program\'s reason.',
  execute: function(ctx) {
    var m = ctx.record;
    if (!m) return { rows: [] };
    var changed = m.colour !== m.firstColour;
    return { rows: [{ id: m.id, title: 'No. ' + m.number, isRed: m.colour === 'red', isGreen: m.colour === 'green',
      photo: [{ src: model.picture(m.crop), name: SHAPE[m.shape], detail: 'Program said ' + m.firstColour + ': ' + m.reason }],
      answerText: m.answer ? (m.answer === 'wrong' ? 'Wrong' : 'Correct') + (changed ? ' (now ' + m.colour + ')' : '') : 'none yet' }] };
  }
});

register({
  name: 'answerPipeMark',
  event: 'button',
  description: 'Saves a person\'s answer for one pipe. Wrong turns its colour round; the program\'s first colour is kept.',
  inputSchema: [{ name: 'answer', type: 'string', required: true, options: [{ value: 'correct', label: 'Correct' }, { value: 'wrong', label: 'Wrong' }] }],
  execute: async function(o) {
    var m = o.system.record;
    var c = await cases().where({ id: m.caseId }).first();
    if (!c || c.status === 'closed') o.system.reject('This case is closed');
    var other = m.firstColour === 'red' ? 'green' : 'red';
    var colour = o.input.answer === 'wrong' ? other : m.firstColour;
    await marks(o.system.user).where({ id: m.id }).update({ answer: o.input.answer, colour: colour, answeredBy: person(o.system.user), answeredAt: new Date() });
    var patch = await count(c.id);
    if (colour !== m.colour) {
      var all = await marks().where({ caseId: c.id }).orderBy('number');
      patch.markedPhoto = await model.redraw(c.photo, all.map(function(x) {
        return { number: Number(x.number), shape: x.shape, colour: x.colour, cx: Number(x.cx), cy: Number(x.cy), width: Number(x.width), height: Number(x.height), angle: Number(x.angle) };
      }));
    }
    await cases(o.system.user).where({ id: c.id }).update(patch);
    return { message: 'Saved: No. ' + m.number + ' is ' + colour + '. ' + (patch.redLeft ? patch.redLeft + ' red left to answer.' : 'All red ones are answered.') };
  }
});

register({
  name: 'answerAllReds',
  event: 'button',
  description: 'Saves Correct for every red pipe that has no answer yet. Answers already given stay.',
  execute: async function(o) {
    var c = await cases().where({ id: o.system.id }).first();
    if (!c || c.status === 'closed') o.system.reject('This case is closed');
    if (c.checkState !== 'done') o.system.reject('The photo is not checked yet');
    await marks(o.system.user).where({ caseId: c.id, colour: 'red' }).whereNull('answer').update({ answer: 'correct', answeredBy: person(o.system.user), answeredAt: new Date() });
    await cases(o.system.user).where({ id: c.id }).update(await count(c.id));
    return {};   // the top of the screen says what is next
  }
});

register({
  name: 'closePipeCase',
  event: 'button',
  description: 'Closes the case once every red pipe is answered; the pipes nobody marked are saved as correct.',
  execute: async function(o) {
    var c = await cases().where({ id: o.system.id }).first();
    if (!c || c.status === 'closed') o.system.reject('This case is already closed');
    var now = await count(c.id);
    if (c.checkState !== 'done' || !now.total) o.system.reject('There are no checked pipes in this case yet');
    if (now.redLeft) o.system.reject(now.redLeft + ' red pipes are not answered yet');
    var by = person(o.system.user);
    await marks(o.system.user).where({ caseId: c.id }).whereNull('answer').update({ answer: 'correct', answeredBy: by, answeredAt: new Date() });
    await marks(o.system.user).where({ caseId: c.id }).update({ locked: true });
    await cases(o.system.user).where({ id: c.id }).update(Object.assign({ status: 'closed', closedByName: by, closedAt: new Date() }, now));
    return {};   // the top of the screen says Closed, by whom and when
  }
});

// Marks are written by the program and by the Correct / Wrong buttons only.
[['refuseMarkEdit', 'beforeSave'], ['refuseMarkEdit2', 'beforeDelete']].forEach(function(f) {
  register({ name: f[0], event: f[1], description: 'A mark is changed only with Correct / Wrong.', execute: function(ctx) { ctx.reject('A pipe is changed only with Correct or Wrong'); } });
});
