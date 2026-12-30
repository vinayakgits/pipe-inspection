# The stdout line protocol every algorithm module speaks to Node, so there is
# exactly one place that knows how a line is shaped — an algorithm module
# calls log()/stage()/fail(), never prints JSON by hand.
#
# Four line kinds, one JSON object per line, always flushed immediately (a
# buffered line is a line Node doesn't see until the process exits, which
# defeats live progress entirely):
#
#   job-log:{"level":"info","message":"..."}   -- routed to the run's log
#   progress:{"stage":"...","done":120,"total":500,"upTo":false,"memoryMb":...}
#                                               -- where it is, and its memory
#   success:{"rowsWritten":123,"metrics":{...}} -- the one and only success line
#   error:{"message":"...","detail":"..."}      -- the one and only failure line
#
# Node's own reader treats the LAST success:/error: line as authoritative and
# never trusts the process exit code alone — see runPython.js. A line kind it
# does not know (an older app, a progress: line) it skips.
#
# PROGRESS AND MEMORY ARE REPORTED BY THEMSELVES. Importing this file starts a
# small background thread that writes a progress: line every REPORT_SECONDS
# with the stage the model last named and the memory, so every model reports
# memory with no code of its own. A model adds where it is:
#
#   stage('Training on all of it')   a new stage (the shared part of a model)
#   tick = counting(500)             the stage counts rounds (the library part),
#   tick(120)                        from the library's own callback
#   counting(2000, up_to=True)       2000 is only the most: it stops when better
#                                    rounds stop coming (early stopping)
#
# Memory in each progress: line, in MB (None when it cannot be read here):
#   memoryMb      this process and everything it started, now
#   peakMb        the most that has been, so far
#   serverTotalMb the server's memory
#   serverUsedMb  in use on the server, by everything (total less available)
#   serverFreeMb  available on the server (what can still be given out)
# Read the same way wherever this runs: it reports the machine it is on.
import json
import os
import subprocess
import sys
import threading
import time

REPORT_SECONDS = 5
# A counting() tick writes at most this often; the thread fills the gaps.
TICK_SECONDS = 1
# And says where it is in the run's log at most this often (and on the last round).
LOG_SECONDS = 30

_lock = threading.Lock()
_state = {'stage': None, 'done': None, 'total': None, 'upTo': False}
_said = {'last': None, 'stage': None, 'at': None}
_peak = [0]
_last_write = [0.0]


def _write(prefix, body):
    with _lock:
        sys.stdout.write(prefix + json.dumps(body) + '\n')
        sys.stdout.flush()


def log(message, level='info'):
    _said['last'] = message
    _write('job-log:', {'level': level, 'message': message})


def success(payload):
    if _said['stage'] and _said['at']:
        log(_said['stage'] + ' took ' + duration_text(time.time() - _said['at']))
        _said['stage'] = None
    report()  # the last memory figures, peak included, before the outcome
    _write('success:', payload)


def fail(message, detail=None):
    report()
    body = {'message': str(message)}
    if detail:
        body['detail'] = str(detail)
    _write('error:', body)


# ---------------------------------------------------------------- progress

def duration_text(seconds):
    """12 s, 3 min 4 s, 1 h 5 min: how long, for a person."""
    s = int(round(max(0, seconds)))
    if s < 60:
        return str(s) + ' s'
    if s < 3600:
        return str(s // 60) + ' min ' + str(s % 60) + ' s'
    return str(s // 3600) + ' h ' + str(s % 3600 // 60) + ' min'


def stage(name):
    """A new stage: said in the run's log (with how long the one before took),
    and in every progress: line until the next one."""
    name = str(name)
    now = time.time()
    repeat = _said['last'] == name      # the model said it just now itself
    if _said['stage'] and _said['at']:
        log(_said['stage'] + ' took ' + duration_text(now - _said['at']))
    _said.update({'stage': name, 'at': now})
    if not repeat:
        log(name)
    _state.update({'stage': name, 'done': None, 'total': None, 'upTo': False})
    report()


def counting(total, up_to=False):
    """The stage now counts rounds (trees, iterations): returns tick(done, score),
    for the library's own callback. up_to: total is only the most (it may stop
    sooner, once the held-back rows stop improving).

    `score`, when the library has one: (name, value, higher_is_better) on the
    held-back rows. Writes a progress: line at most once a TICK_SECONDS, and
    says in the run's log at most once a LOG_SECONDS where it is: the round,
    the score and the best so far, and about how long is left —

      Checking accuracy on the held-back rows: round 400 of up to 2,000 ·
      logloss 0.3120, best 0.3101 at round 380 · at most about 12 min left
    """
    _state.update({'done': 0, 'total': int(total), 'upTo': bool(up_to)})
    report()
    started = time.time()
    said = [started]
    best = {'value': None, 'round': None}

    def tick(done, score=None):
        done = int(done)
        _state['done'] = done
        total = _state['total']
        if done >= total or time.time() - _last_write[0] >= TICK_SECONDS:
            report()
        if score is not None:
            name, value, higher = score
            if value is not None and (best['value'] is None or (value > best['value'] if higher else value < best['value'])):
                best.update(value=value, round=done)
        now = time.time()
        if now - said[0] >= LOG_SECONDS or done >= total:
            said[0] = now
            parts = [(_state['stage'] + ': ' if _state['stage'] else '') + 'round ' + '{:,}'.format(done) +
                     ' of ' + ('up to ' if up_to else '') + '{:,}'.format(total)]
            if score is not None and score[1] is not None:
                parts.append(str(score[0]) + ' ' + '{:.4f}'.format(score[1]) +
                             (', best ' + '{:.4f}'.format(best['value']) + ' at round ' + '{:,}'.format(best['round']) if best['round'] != done else ', the best so far'))
            if 0 < done < total:
                left = (now - started) / done * (total - done)
                parts.append(('at most about ' if up_to else 'about ') + duration_text(left) + ' left')
            log(' · '.join(parts))
    return tick


def report():
    """One progress: line now: the stage, and the memory."""
    body = dict(_state)
    body.update(memory())
    _last_write[0] = time.time()
    try:
        _write('progress:', body)
    except (ValueError, OSError):
        pass  # stdout closed: the run is over


# ---------------------------------------------------------------- memory

def _linux_table():
    """{pid: (ppid, rss KB)} from /proc, without starting a process."""
    out = {}
    page_kb = os.sysconf('SC_PAGE_SIZE') // 1024
    for name in os.listdir('/proc'):
        if not name.isdigit():
            continue
        try:
            with open('/proc/' + name + '/stat') as f:
                stat = f.read()
            with open('/proc/' + name + '/statm') as f:
                rss_pages = int(f.read().split()[1])
        except (OSError, ValueError, IndexError):
            continue
        # The name in (…) may hold spaces: the fields after it are split.
        ppid = int(stat[stat.rfind(')') + 2:].split()[1])
        out[int(name)] = (ppid, rss_pages * page_kb)
    return out


def _ps_table():
    """{pid: (ppid, rss KB)} from ps (macOS, other Unix)."""
    text = subprocess.run(['ps', '-A', '-o', 'pid=,ppid=,rss='], capture_output=True, text=True, timeout=5).stdout
    out = {}
    for line in text.splitlines():
        p = line.split()
        if len(p) >= 3:
            out[int(p[0])] = (int(p[1]), int(p[2]))
    return out


def own_memory_mb():
    """MB held by this process and everything it started (Prophet's Stan,
    a library's workers), or None where it cannot be read (Windows)."""
    try:
        table = _linux_table() if os.path.isdir('/proc/self') else _ps_table()
    except Exception:
        return None
    children = {}
    for pid, (ppid, _) in table.items():
        children.setdefault(ppid, []).append(pid)
    kb, stack, seen = 0, [os.getpid()], set()
    while stack:
        pid = stack.pop()
        if pid in seen or pid not in table:
            continue
        seen.add(pid)
        kb += table[pid][1]
        stack.extend(children.get(pid, []))
    return round(kb / 1024) if kb else None


def server_memory_mb():
    """(total, available) MB of the machine this runs on, or (None, None)."""
    try:
        if os.path.exists('/proc/meminfo'):
            info = {}
            with open('/proc/meminfo') as f:
                for line in f:
                    k, v = line.split(':', 1)
                    info[k] = int(v.split()[0])
            return round(info['MemTotal'] / 1024), round(info.get('MemAvailable', info.get('MemFree', 0)) / 1024)
        if sys.platform == 'darwin':
            total = int(subprocess.run(['sysctl', '-n', 'hw.memsize'], capture_output=True, text=True, timeout=5).stdout)
            vm = subprocess.run(['vm_stat'], capture_output=True, text=True, timeout=5).stdout
            page = int(vm.split('page size of ')[1].split()[0]) if 'page size of ' in vm else 4096
            pages = {}
            for line in vm.splitlines()[1:]:
                if ':' in line:
                    k, v = line.split(':', 1)
                    pages[k.strip()] = int(v.strip().rstrip('.') or 0)
            # What macOS can give out: free, inactive, speculative and purgeable pages.
            free = sum(pages.get(k, 0) for k in ('Pages free', 'Pages inactive', 'Pages speculative', 'Pages purgeable'))
            return round(total / 1048576), round(free * page / 1048576)
    except Exception:
        pass
    return None, None


def memory():
    """This run's memory and the server's, in MB: see the top of this file."""
    mb = own_memory_mb()
    if mb and mb > _peak[0]:
        _peak[0] = mb
    total, free = server_memory_mb()
    return {
        'memoryMb': mb,
        'peakMb': _peak[0] or None,
        'serverTotalMb': total,
        'serverUsedMb': (total - free) if total is not None and free is not None else None,
        'serverFreeMb': free,
    }


def _reporter():
    while True:
        time.sleep(REPORT_SECONDS)
        if time.time() - _last_write[0] >= REPORT_SECONDS - 0.5:
            report()


# Started on import, so every model reports its memory without a line of its own.
# A daemon: it never keeps the process alive once the step is done.
threading.Thread(target=_reporter, name='xeplr-progress', daemon=True).start()
