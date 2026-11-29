// The connection screen of MARIS Desktop Pro. It talks only to the app (window.__TAURI__); the
// MARIS site it opens afterwards gets no access to the app.
const invoke = window.__TAURI__.core.invoke;
const $ = (id) => document.getElementById(id);
const setStatus = (id, text, kind) => {
  const el = $(id);
  el.textContent = text || '';
  el.className = `status ${kind || ''}`;
};
const fmt = (n, unit) => (n === null || n === undefined ? '—' : `${Math.round(n * 10) / 10} ${unit}`);

async function refresh() {
  const s = await invoke('state');
  $('version').textContent = `Phiên bản ${s.version}`;
  if (!$('server').value) $('server').value = s.server || s.issuedServer || '';
  $('step-server').classList.toggle('done', !!s.server);
  if (s.server) setStatus('server-status', `Đã kết nối ${s.server} (đã ghi nhớ ${s.pinnedKeys} khóa bên cấp bản quyền)`, 'ok');
  $('step-device').setAttribute('aria-disabled', String(!s.server));
  $('pairing').disabled = !s.server;
  $('pair-form').querySelector('button').disabled = !s.server;
  $('step-device').classList.toggle('done', s.paired);
  if (s.paired) setStatus('pair-status', `Đã xác thực: ${s.deviceName || 'máy này'}. Máy hiện trên trang Hạ tầng của MARIS.`, 'ok');
  $('open').disabled = !s.server;
  if (s.update) {
    $('step-update').hidden = false;
    $('update-text').textContent = `Có bản ${s.update.version} đã được duyệt, chữ ký hợp lệ. ${s.update.changelog}`;
  }
  return s;
}

async function hardware() {
  try {
    const h = await invoke('hardware');
    const rows = [
      ['Máy', h.info.hostname || '—'],
      ['Hệ điều hành', `${h.info.os || '—'} (${h.info.arch})`],
      ['CPU', `${h.info.cpuModel || '—'}, ${h.info.cpuCores} nhân, đang dùng ${fmt(h.now.cpuPct, '%')}`],
      ['RAM', `${fmt(h.now.ramUsedMb / 1024, 'GB')} / ${fmt(h.now.ramTotalMb / 1024, 'GB')}`],
      ['Ổ đĩa', `${fmt(h.now.diskUsedGb, 'GB')} / ${fmt(h.now.diskTotalGb, 'GB')}`],
    ];
    $('hardware').replaceChildren(...rows.flatMap(([k, v]) => [Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })]));
    $('step-hardware').classList.add('done');
  } catch (e) {
    $('hardware').textContent = `Không đọc được phần cứng: ${e}`;
  }
}

$('server-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setStatus('server-status', 'Đang kiểm tra…');
  try {
    const a = await invoke('connect', { server: $('server').value });
    setStatus('server-status', `Máy chủ MARIS ${a.version}`, 'ok');
    await refresh();
  } catch (e) {
    setStatus('server-status', String(e), 'err');
  }
});

$('pair-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setStatus('pair-status', 'Đang xác thực…');
  try {
    const name = await invoke('pair', { pairing: $('pairing').value });
    $('pairing').value = '';
    setStatus('pair-status', `Đã xác thực: ${name}`, 'ok');
    await refresh();
    invoke('check_update').then(refresh).catch(() => {});
  } catch (e) {
    setStatus('pair-status', String(e), 'err');
  }
});

$('update-btn').addEventListener('click', async () => {
  $('update-btn').disabled = true;
  setStatus('update-status', 'Đang tải và kiểm tra checksum…');
  try {
    await invoke('install_update');
  } catch (e) {
    setStatus('update-status', String(e), 'err');
    $('update-btn').disabled = false;
  }
});

$('open').addEventListener('click', () => invoke('open_maris').catch((e) => setStatus('server-status', String(e), 'err')));

(async () => {
  const s = await refresh();
  hardware();
  // Ready from an earlier run: straight to MARIS, unless the menu asked for this screen.
  if (s.server && s.paired && !new URLSearchParams(location.search).has('setup')) {
    try {
      await invoke('connect', { server: s.server });
      await invoke('open_maris');
    } catch (e) {
      setStatus('server-status', String(e), 'err');
    }
  }
})();
