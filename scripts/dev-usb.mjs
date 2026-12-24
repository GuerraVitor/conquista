// Desenvolvimento com o celular Android no cabo USB: espera a autorização,
// encaminha a porta, abre o jogo no celular e sobe o Vite (se já não estiver no ar).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const PORT = 5173;
const URL = `http://localhost:${PORT}`;
const sdk = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const local = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const ADB = existsSync(local) ? local : 'adb';
const adb = (...args) => execFileSync(ADB, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const online = () => fetch(URL, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

if (!(await online())) {
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { stdio: 'inherit' });
  vite.on('exit', (code) => process.exit(code ?? 0));
  while (!(await online())) await sleep(300);
}

const HELP = {
  none: 'Nenhum celular encontrado: conecte o cabo e ligue "USB debugging".',
  unauthorized: 'Desbloqueie o celular e toque em "Allow" no aviso "Allow USB debugging?".',
  offline: 'Celular offline: tire e recoloque o cabo.',
};
let shown = '';
for (;;) {
  const lines = adb('devices').split(/\r?\n/).slice(1).filter((l) => l.includes('\t'));
  const devices = lines.map((l) => l.split('\t'));
  const ready = devices.find(([, state]) => state === 'device');
  if (ready) {
    const [serial] = ready;
    adb('-s', serial, 'reverse', `tcp:${PORT}`, `tcp:${PORT}`);
    adb('-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', URL);
    console.log(`Jogo aberto no celular (${URL}). As mudanças no código aparecem na hora.`);
    break;
  }
  const state = devices[0]?.[1] ?? 'none';
  if (state !== shown) {
    console.log(HELP[state] ?? `Estado do celular: ${state}`);
    // Faz o celular mostrar o aviso de novo.
    if (state === 'unauthorized') try { adb('reconnect'); } catch { /* tenta na próxima volta */ }
    shown = state;
  }
  await sleep(1500);
}
