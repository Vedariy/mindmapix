import { describe, expect, it } from 'vitest';
import {
  trustMaterial,
  trustFrame,
} from '../../components/dashboard/TrustScene';

describe('Парадокс', () => {
  it('проводит одну дугу на пару, оборванные нити распадаются до накопления', () => {
    for (let seed = 0; seed < 8; seed++) {
      const matter = trustMaterial(seed);
      const pairs = matter.map(({ a, b }) => [a, b].sort().join('-'));
      expect(new Set(pairs).size).toBe(4);
      expect(matter).toHaveLength(4);
      for (const thread of matter.filter((m) => m.incomplete)) {
        const frame = (t: number) => trustFrame([thread], t);
        expect(thread.reach).toBeLessThan(1);
        expect(frame(thread.release)).not.toEqual(frame(5));
        expect(frame(thread.release + 0.91)).toEqual(frame(5));
        expect(frame(5)).not.toEqual(frame(7));
      }
    }
  });
  it('доводит четыре луча до рамок независимо от направления поиска', () => {
    for (let seed = 0; seed < 32; seed++) {
      const matter = trustMaterial(seed);
      const [spokes] = trustFrame(matter, 14);
      for (const endpoint of [
        '0.00 -87.00',
        '72.00 0.00',
        '0.00 87.00',
        '-75.00 0.00',
      ]) {
        expect(spokes.split('M' + endpoint + 'h')).toHaveLength(2);
      }
    }
  });
  it('сохраняет частицы, замирает с 7 до 9 с и заканчивает связи до появления слова', () => {
    const matter = trustMaterial(17);
    const frame = (time: number) => trustFrame(matter, time);
    expect(frame(0).join('')).toBe('');
    expect(frame(7)).toEqual(frame(8));
    expect(frame(7)).toEqual(frame(9));
    expect(frame(9.6)).not.toEqual(frame(9));
    for (const t of [3, 4, 5, 6, 7, 8, 9, 9.8, 10, 12, 14, 15]) {
      const d = frame(t).join('');
      expect(d).not.toContain('NaN');
      expect(d.match(/M/g)).toHaveLength(640);
    }
    expect(frame(15)[1].match(/M/g)).toHaveLength(384);
    expect(frame(15)[0].match(/M/g)).toHaveLength(256);
    expect(frame(13.9)).not.toEqual(frame(14));
    expect(frame(14)).toEqual(frame(15));
    expect(frame(15)).toEqual(frame(16));
  });
});
