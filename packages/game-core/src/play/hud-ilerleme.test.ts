// 2.1.0: bölüm içi ilerleme çubuğu koşarken ilerlemeli (eskiden yalnız ölüp kontrol noktasına sıçrayınca güncelleniyordu).
import { describe, expect, it, vi } from 'vitest';

const progress: number[] = [];
vi.mock('phaser', () => ({ default: {} }));
vi.mock('../art', () => ({ luckyNoteTexture: () => '' }));
vi.mock('../render/util', () => ({ FONT: '' }));
vi.mock('../render', () => ({
  LevelHud: class {
    setNotes() {} setCochleas() {} setTimer() {} setEscort() {} setMelody() {} setLives() {} setShield() {}
    setProgress(p: number) { progress.push(p); }
  },
}));

const { createHud } = await import('./visuals');

describe('HUD ilerleme çubuğu', () => {
  it('kare başına küçük ilerlemeler birikince çubuk güncellenir', () => {
    progress.length = 0;
    const hud = createHud({} as never, 0);
    const snap = (pct: number) => ({ notes: 0, notesTotal: 10, cochleas: 0, cochleasTotal: 1, lives: 3, pct, timeLeft: null, escort: null, melody: null, shield: 0 });
    // 60 karede 0'dan 0,06'ya: kare başına 0,001 (eşik 0,002'nin altında)
    for (let i = 0; i <= 60; i++) hud.update(snap(i * 0.001));
    expect(progress[0]).toBe(0);
    expect(progress.length).toBeGreaterThan(10);
    expect(progress[progress.length - 1]).toBeGreaterThanOrEqual(0.057);
  });
  it('değişmeyen ilerlemede her kare yeniden çizilmez', () => {
    progress.length = 0;
    const hud = createHud({} as never, 0);
    const s = { notes: 0, notesTotal: 10, cochleas: 0, cochleasTotal: 1, lives: 3, pct: 0.5, timeLeft: null, escort: null, melody: null, shield: 0 };
    for (let i = 0; i < 30; i++) hud.update(s);
    expect(progress).toEqual([0.5]);
  });
});
