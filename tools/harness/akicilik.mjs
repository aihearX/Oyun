#!/usr/bin/env node
// Akıcılık ölçümü (2.1.2): bölüm ekranının gerçekten çizdiği kareleri sayar (her WebGL "clear" = bir çizilen kare) ve kare aralıklarından
// ortalama kare hızı, takılma oranı (33 ms'yi aşan aralıklar) ve en kötü %5'lik aralığı çıkarır.
// Zayıf telefon benzetimi: işlemci yavaşlatma (CDP Emulation.setCPUThrottlingRate) + telefon ekranı (393×852 CSS px, piksel oranı 2,75).
// --hizli-ekran: tarayıcının ekran eşitlemesi kapatılır (rAF sınırsız): 90/120 Hz ekranlı telefonlarda olduğu gibi oyun 60'tan fazla kare
// çizmeye zorlanır. Ölçüm insan oyunu yolunda (bot=1&human=1: gerçek piksel oranı ve kalite bekçisi açık); oyuncu dokunmaz.
// Kalite kaydı (odi-gfx) her koşuda sıfırdan başlar; --tur N ile aynı sayfada N bölüm üst üste açılır (kalite öğrenmesi görülsün diye).
// Kullanım: node tools/harness/akicilik.mjs [--levels 3,12,20] [--cpu 4] [--hizli-ekran] [--sure 8] [--tur 1] [--no-build] [--tag isim] [--gpu]
//           [--sinirsiz] (kare sınırı kapalı: aynı koşulda öncesi/sonrası karşılaştırması) [--ekran-hz 120] (düzenli N Hz telefon ekranı benzetimi)
// Çıktı: tablo konsola ve tools/harness/out/<tag>/akicilik.json
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1'] : []).filter(Boolean));
const levels = (args.levels ?? '3').split(',').map(Number).filter((n) => n > 0);
const CPU = Math.max(1, Number(args.cpu ?? 1));
const SURE = Math.max(3, Number(args.sure ?? 8));
const TUR = Math.max(1, Number(args.tur ?? 1));
const root = resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const tag = args.tag ?? 'akicilik';
const outDir = resolve(root, 'tools/harness/out', tag); mkdirSync(outDir, { recursive: true });
const distDir = resolve(outDir, 'dist');
const run = (cmd, a, opts = {}) => new Promise((res, rej) => { const p = spawn(cmd, a, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...opts }); p.on('exit', (c) => (c === 0 ? res() : rej(new Error(`${cmd} ${a.join(' ')} → ${c}`)))); });

if (!args['no-build'] || !existsSync(resolve(distDir, 'index.html'))) await run('npx', ['vite', 'build', '--outDir', distDir, '--emptyOutDir'], { cwd: resolve(root, 'apps/web') });
const port = await new Promise((res, rej) => { const s = createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--outDir', distDir], { cwd: resolve(root, 'apps/web'), stdio: 'ignore', shell: process.platform === 'win32' });
const stop = () => { try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(preview.pid), '/T', '/F'], { stdio: 'ignore' }); else preview.kill('SIGKILL'); } catch { /* kapalı */ } };
process.on('exit', stop);
const base = `http://localhost:${port}`;
for (const until = Date.now() + 90_000; ;) {
  if (await fetch(base, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false)) break;
  if (Date.now() > until) throw new Error('vite preview yanıt vermedi');
  await new Promise((r) => setTimeout(r, 250));
}

const flags = ['--autoplay-policy=no-user-gesture-required'];
if (args['hizli-ekran']) flags.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
if (!args.gpu) flags.push('--use-gl=swiftshader', '--enable-unsafe-swiftshader');
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM, args: flags });

/** sayfaya: her WebGL clear (Phaser her çizilen karede bir kez) zaman damgası */
const KANCA = () => {
  window.__kare = [];
  for (const P of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!P) continue; const c = P.prototype.clear;
    P.prototype.clear = function (m) { if (this.canvas?.isConnected !== false) window.__kare.push(performance.now()); return c.call(this, m); };
  }
};
const ozet = (ts) => {
  const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
  if (!d.length) return { fps: 0, takilma: 1, p95: 0, kare: 0 };
  const span = ts[ts.length - 1] - ts[0]; const s = [...d].sort((a, b) => a - b);
  return { fps: +(d.length * 1000 / span).toFixed(1), takilma: +(d.filter((x) => x > 33.4).length / d.length * 100).toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), kare: d.length };
};

const rows = [];
for (const n of levels) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(KANCA);
  if (args.sinirsiz) await page.addInitScript(() => { window.__odiKareSiniriKapali = true; });
  // --ekran-hz N: telefon ekranı gibi düzenli N Hz yenileme (rAF, yenileme sınırlarına hizalı zamanlayıcıyla; çağrı anı gerçek
  // tarayıcıdaki gibi 0-3 ms oynar). Tarayıcının --disable-frame-rate-limit modu çizim olmayan yenilemeleri seyreltiyor, telefona benzemiyor.
  if (args['ekran-hz']) await page.addInitScript((hz) => {
    const adim = 1000 / hz; const t0 = performance.now(); let bekleyen = []; let kurulu = false; let id = 0;
    const sonraki = () => { const now = performance.now(); const k = Math.floor((now - t0) / adim) + 1; return Math.max(0, t0 + k * adim - now); };
    const calis = () => { kurulu = false; const l = bekleyen; bekleyen = []; const ts = performance.now(); for (const [, f] of l) { try { f(ts); } catch (e) { setTimeout(() => { throw e; }); } } };
    window.requestAnimationFrame = (f) => { bekleyen.push([++id, f]); if (!kurulu) { kurulu = true; setTimeout(calis, sonraki()); } return id; };
    window.cancelAnimationFrame = (x) => { bekleyen = bekleyen.filter(([i]) => i !== x); };
  }, Number(args['ekran-hz']));
  // ekranın kendi yenileme sayısı (rAF): seyreltmenin neye göre yapıldığını görmek için
  await page.addInitScript(() => { window.__raf = 0; const f = () => { window.__raf++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const cdp = await ctx.newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  for (let tur = 1; tur <= TUR; tur++) {
    await page.goto(`${base}/?bot=1&human=1&ipucu=0&level=${n}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__odi && window.__odi.spec, null, { timeout: 60_000 });
    await page.waitForTimeout(1500); // açılış ve doku üretimi
    // "Dokun ve başla": bölüm başlar (kalite bekçisi yalnız başlamış bölümde ölçer); oyuncu sonra dokunmaz
    await page.mouse.click(196, 600).catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate(() => { window.__kare = []; window.__raf = 0; window.__raf0 = performance.now(); });
    await page.waitForTimeout(SURE * 1000);
    const r = await page.evaluate(() => ({ ts: window.__kare.slice(), gfx: localStorage.getItem('odi-gfx'), basladi: !!window.__odi?.events?.some((e) => e.type === 'started'), ekranHz: Math.round(window.__raf * 1000 / (performance.now() - window.__raf0)), bitti: !!window.__odi?.done, cizim: (() => { const c = document.querySelector('canvas'); return c ? `${c.width}x${c.height}` : '-'; })() }));
    const o = ozet(r.ts);
    const kalite = r.gfx ? JSON.parse(r.gfx) : null;
    rows.push({ bolum: n, tur, ...o, ekranHz: r.ekranHz, tuval: r.cizim, basladi: r.basladi, bitti: r.bitti, kalite });
    console.log(`L${n} tur ${tur}: ${o.fps} fps · takılma %${o.takilma} · p95 ${o.p95} ms · tuval ${r.cizim} · ${r.basladi ? (r.bitti ? 'bölüm bitti' : 'oynanıyor') : 'BAŞLAMADI'} · keskinlik basamağı ${kalite?.b ?? 0} · ekran ${r.ekranHz} Hz`);
  }
  await ctx.close();
}
await browser.close();
writeFileSync(resolve(outDir, 'akicilik.json'), JSON.stringify({ cpu: CPU, hizliEkran: !!args['hizli-ekran'], gpu: !!args.gpu, rows }, null, 1));
stop();
process.exit(0);
