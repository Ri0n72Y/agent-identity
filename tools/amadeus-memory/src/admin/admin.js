(() => {
  const term = new Terminal({
    disableStdin: true,
    cursorBlink: false,
    cursorStyle: 'bar',
    fontFamily: 'Cascadia Code, Consolas, monospace',
    fontSize: 13,
    lineHeight: 1.22,
    scrollback: 6000,
    theme: {
      background: '#0b1017', foreground: '#dce4ee', cursor: '#0b1017',
      selectionBackground: '#3e526f', brightBlack: '#8190a4',
      cyan: '#83b4ff', green: '#7bdcae', yellow: '#f3c779', red: '#f39797',
    },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const container = document.getElementById('terminal');
  const status = document.getElementById('status');
  term.open(container);
  new ResizeObserver(() => fit.fit()).observe(container);
  fit.fit();

  // All data is plain text. Do not let paths or other fields inject terminal control sequences.
  const clean = value => String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '�');
  const color = (code, value) => '\x1b[' + code + 'm' + clean(value) + '\x1b[0m';
  const localTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
  });
  function format(entry) {
    const { requestId, method, path, status, durationMs, ...rest } = entry.fields;
    const failed = (typeof status === 'number' && status >= 400) ||
      entry.event === 'http.error' || entry.event.endsWith('.invalid') || entry.event.endsWith('_failed');
    const tone = failed ? '31' : entry.event.endsWith('.complete') || entry.event === 'http.response' ? '32' : '36';
    const parts = [
      color('90', localTime.format(new Date(entry.timestamp))),
      color('90', 'DEBUG'),
      color(tone, entry.event.padEnd(23)),
    ];
    if (requestId) parts.push(color('90', '[' + String(requestId).slice(0, 8) + ']'));
    if (method) parts.push(clean(method));
    if (path) parts.push(clean(path));
    if (status !== undefined) parts.push(color(status >= 400 ? '31' : '32', status));
    if (durationMs !== undefined) parts.push(clean(durationMs) + 'ms');
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) parts.push(clean(key) + '=' + clean(value));
    }
    return parts.join(' ');
  }

  let instance;
  let after = 0;
  function setStatus(state, text) {
    status.dataset.state = state;
    status.textContent = text;
  }
  document.getElementById('clear').addEventListener('click', () => {
    // Clear only this browser view; leave the read cursor and server buffer untouched.
    term.reset();
  });
  async function poll() {
    try {
      const query = new URLSearchParams({ after: String(after) });
      if (instance) query.set('instance', instance);
      const response = await fetch('/logs?' + query, {
        cache: 'no-store', signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (data.reset && instance) term.writeln(color('33', '--- Service restarted; new log stream ---'));
      if (data.gap) term.writeln(color('33', '--- Older events expired from the server buffer ---'));
      if (data.reset) after = 0;
      instance = data.instance;
      // Write one batch; the cursor advances only after it has entered the terminal.
      if (data.entries.length) {
        const lines = data.entries.map(format).join('\r\n') + '\r\n';
        await new Promise(resolve => term.write(lines, resolve));
        after = data.entries[data.entries.length - 1].sequence;
      }
      setStatus('online', 'Connected');
    } catch {
      setStatus('offline', 'Disconnected · retrying');
    } finally {
      setTimeout(poll, 1000);
    }
  }
  poll();
})();
