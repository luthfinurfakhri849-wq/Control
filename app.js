const $ = id => document.getElementById(id);
let mode = null, timer = null, camera = null, lit = false;

// Minta kamera belakang; hasilnya null jika senter tidak bisa dikendalikan
function getTorch() {
  if (!camera) camera = (async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      const track = stream.getVideoTracks()[0];
      if (track.getCapabilities?.().torch) return track;
      track.stop();
    } catch (e) {}
    return null;
  })();
  return camera;
}

async function light(on) {
  lit = on;
  const pending = camera;
  const track = pending && await pending;
  if (pending !== camera) return;
  if (track) {
    try { await track.applyConstraints({ advanced: [{ torch: lit }] }); return; } catch (e) {}
  }
  document.body.classList.toggle('lit', lit);
}

async function release() {
  const pending = camera;
  camera = null;
  const track = pending && await pending;
  if (track) track.stop();
}

let volume = 0.5, audio = null, gain = null, buzzing = null, beeping = null;
let target = 0, waiting = null, ringing = false, wake = null;

function press(id, on) {
  $(id).textContent = on ? 'ON' : 'OFF';
  $(id).setAttribute('aria-pressed', on);
}

// Harus dipanggil dari ketukan agar browser mengizinkan suara
function sound() {
  if (!audio) {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    gain = audio.createGain();
    gain.connect(audio.destination);
  }
  audio.resume();
  gain.gain.value = volume;
}

function beep() {
  const o = audio.createOscillator();
  o.type = 'square';
  o.frequency.value = 880;
  o.connect(gain);
  o.start();
  o.stop(audio.currentTime + 0.3);
}

function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  $('vol').textContent = Math.round(volume * 100) + '%';
  if (gain) gain.gain.value = volume;
}

function stopLight() {
  mode = null;
  clearTimeout(timer);
  lit = false;
  document.body.classList.remove('lit');
  release();
  press('flash', false);
  press('blink', false);
}

async function startLight(next) {
  stopLight();
  mode = next;
  press(next, true);
  const request = getTorch();
  const track = await request;
  if (request !== camera) return;
  $('info').textContent = track ? '' : 'Senter tidak bisa diakses, jadi layar yang menyala.';
  if (next === 'flash') return light(true);
  // Layar dibuat lebih lambat (maks. 3 kedip/detik) agar tidak memicu kejang
  const delay = track ? 100 : 170;
  const tick = async on => {
    if (request !== camera) return;
    await light(on);
    if (request === camera) timer = setTimeout(tick, delay, !on);
  };
  tick(true);
}

function toggle(next) {
  if (ringing) return;
  if (mode === next) stopLight(); else startLight(next);
}

function buzz(on) {
  clearInterval(buzzing);
  clearInterval(beeping);
  buzzing = beeping = null;
  press('getar', on);
  if (!on) return navigator.vibrate?.(0);
  sound();
  setVolume(1);
  const shake = () => navigator.vibrate?.(1000);
  shake();
  beep();
  buzzing = setInterval(shake, 1000);
  beeping = setInterval(beep, 600);
  if (!navigator.vibrate) $('info').textContent = 'HP atau browser ini tidak mendukung getar, hanya suara.';
}

async function notify(body) {
  try {
    if (Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Flash App', { body, icon: 'icon-192.png', tag: 'alarm', renotify: true, requireInteraction: true });
  } catch (e) {}
}

async function keepAwake() {
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) {}
}

function alarmOff(message) {
  clearInterval(waiting);
  waiting = null;
  target = 0;
  if (ringing) { ringing = false; stopLight(); buzz(false); }
  wake?.release().catch(() => {});
  wake = null;
  press('alarm', false);
  $('status').textContent = message;
}

function check() {
  if (ringing || !target || Date.now() < target) return;
  ringing = true;
  clearInterval(waiting);
  $('status').textContent = 'ALARM BERBUNYI. Tekan ON untuk mematikan.';
  startLight('blink');
  buzz(true);
  notify('Waktunya! Buka aplikasi lalu matikan alarm.');
  $('alarm').scrollIntoView({ block: 'center' });
}

$('alarm').onclick = async () => {
  if (target) return alarmOff('Alarm dimatikan.');
  const when = new Date(`${$('date').value}T${$('h').value}:${$('m').value}:${$('s').value}`).getTime();
  if (!(when > Date.now())) { $('status').textContent = 'Pilih waktu yang belum lewat.'; return; }
  target = when;
  press('alarm', true);
  sound();
  navigator.vibrate?.(100);
  const text = 'Alarm aktif: ' + new Date(when).toLocaleString('id-ID');
  $('status').textContent = text + '. Jangan tutup aplikasi.';
  waiting = setInterval(check, 250);
  keepAwake();
  try { await Notification.requestPermission(); } catch (e) {}
  if (target !== when) return;
  notify(text);
  // Minta izin kamera sekarang agar tidak muncul saat alarm berbunyi
  if (!mode) { await getTorch(); if (!mode) release(); }
};

$('flash').onclick = () => toggle('flash');
$('blink').onclick = () => toggle('blink');
$('getar').onclick = () => { if (!ringing) buzz(!buzzing); };
$('down').onclick = () => { sound(); setVolume(volume - 0.1); beep(); };
$('up').onclick = () => { sound(); setVolume(volume + 0.1); beep(); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (!ringing) stopLight(); return; }
  if (!target) return;
  keepAwake();
  if (ringing) { startLight('blink'); buzz(true); } else check();
});

const pad = n => String(n).padStart(2, '0');
const now = new Date();
$('date').value = $('date').min = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
for (const [id, max, value] of [['h', 24, now.getHours()], ['m', 60, now.getMinutes()], ['s', 60, 0]]) {
  for (let i = 0; i < max; i++) $(id).add(new Option(pad(i), pad(i)));
  $(id).value = pad(value);
}

let prompt_;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; $('install').hidden = false; });
$('install').onclick = async () => { $('install').hidden = true; await prompt_.prompt(); };
addEventListener('appinstalled', () => $('install').hidden = true);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
