// Runs the photo program (../../../model, xeplr model format) and keeps its pictures.
// It is started once per photo: python model.py <step> <job folder>. One at a time, because
// each run uses all the processor and about a gigabyte of memory.
var fs = require('fs');
var os = require('os');
var path = require('path');
var { spawn } = require('child_process');
var { dataDir } = require('@xeplr/actions');
var { generateId } = require('@xeplr/utils/lib/helpers');

var TIME_LIMIT_MS = 5 * 60 * 1000;
var last = Promise.resolve();

/** Absolute path of a file a form stored (a file field's value). */
function storedFile(rel) { return dataDir.resolve(path.join('screens', String(rel || '')), 'The file'); }

/** Keeps a picture the way a file field does: the value for the column. */
function store(table, name, from) {
  var rel = table + '/' + generateId() + '__' + name;
  var full = storedFile(rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.copyFileSync(from, full);
  return rel;
}

/** A stored picture as text a screen can draw, or null when it is gone. */
function picture(rel) {
  if (!rel) return null;
  try { return 'data:image/jpeg;base64,' + fs.readFileSync(storedFile(rel)).toString('base64'); } catch (e) { return null; }
}

function runStep(step, folder) {
  return new Promise(function(resolve, reject) {
    var child = spawn(process.env.PIPE_MODEL_PYTHON, [path.join(process.env.PIPE_MODEL_DIR, 'model.py'), step, folder], { windowsHide: true });
    var out = '';
    var err = '';
    var timer = setTimeout(function() { child.kill(); reject(new Error('the photo took too long')); }, TIME_LIMIT_MS);
    child.stdout.on('data', function(d) { out += d; });
    child.stderr.on('data', function(d) { err = (err + d).slice(-2000); });
    child.on('error', function(e) { clearTimeout(timer); reject(new Error('the photo program could not start (' + e.code + ')')); });
    child.on('close', function() {
      clearTimeout(timer);
      var line = out.split(/\r?\n/).filter(function(l) { return /^(success|error):/.test(l); }).pop();
      if (line && line.indexOf('success:') === 0) return resolve();
      var body = {};
      try { body = JSON.parse(line.slice('error:'.length)); } catch (e) { /* no last line: it crashed */ }
      if (body.detail || err) console.error('[pipe model] ' + step + ':', body.detail || '', err);
      reject(new Error(body.message || 'the photo program stopped without an answer'));
    });
  });
}

/** Runs one step in a folder of its own, which is always removed after. use(folder) reads the results. */
function run(step, photoRel, files, input, settings, use) {
  var turn = last.then(async function() {
    var folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pipe-inspection-'));
    try {
      var photo = 'photo' + path.extname(photoRel);
      fs.copyFileSync(storedFile(photoRel), path.join(folder, photo));
      if (input) fs.writeFileSync(path.join(folder, files.input), JSON.stringify(input));
      fs.writeFileSync(path.join(folder, 'job.json'), JSON.stringify({ files: Object.assign({ photo: photo }, files), settings: settings }));
      await runStep(step, folder);
      return await use(folder);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
  last = turn.catch(function() {});
  return turn;
}

/** Photo, and what to check: { expected, sizeLimit, targetSize } (each may be null) -> { plain, result, marked, crops: { number: path } } */
function check(photoRel, settings) {
  return run('predict', photoRel, { output: 'marks.json', marked: 'marked.jpg', plain: 'plain.jpg', crops: 'crops' }, null, settings, function(folder) {
    var result = JSON.parse(fs.readFileSync(path.join(folder, 'marks.json'), 'utf8'));
    var crops = {};
    result.marks.forEach(function(m) { crops[m.number] = store('pipe_marks', m.number + '.jpg', path.join(folder, 'crops', m.number + '.jpg')); });
    return { result: result, plain: store('pipe_cases', 'plain.jpg', path.join(folder, 'plain.jpg')), marked: store('pipe_cases', 'marked.jpg', path.join(folder, 'marked.jpg')), crops: crops };
  });
}

/** The marked photo again, with the marks' colours as they are now -> its path. */
function redraw(photoRel, marks) {
  return run('draw', photoRel, { input: 'marks.json', marked: 'marked.jpg' }, { marks: marks }, {}, function(folder) {
    return store('pipe_cases', 'marked.jpg', path.join(folder, 'marked.jpg'));
  });
}

module.exports = { check: check, redraw: redraw, picture: picture };
