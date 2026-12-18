// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import {
  horizonField,
  shoreAppearance,
  noteTime,
  horizonLanding,
  peripheralNotes,
  placeNotes,
  clusters,
  pinNote,
  moveNote,
} from '../../components/dashboard/noteLayout';

describe('Home note field', () => {
  it.each([
    [320, 520],
    [740, 405],
    [1164, 630],
    [1800, 960],
  ])(
    'leaves the centre and trash free without overlapping memories at %i × %i',
    (width, height) => {
      const slots = peripheralNotes(100, width, height);
      expect(slots.length).toBeGreaterThanOrEqual(width > 1000 ? 9 : 2);
      expect(peripheralNotes(2, width, height)).toEqual(slots.slice(0, 2));
      for (const [i, p] of slots.entries()) {
        expect(p.left - p.width / 2).toBeGreaterThanOrEqual(0);
        expect(p.top - p.height / 2).toBeGreaterThanOrEqual(0);
        expect(p.left + p.width / 2).toBeLessThanOrEqual(width);
        expect(p.top + p.height / 2).toBeLessThanOrEqual(height);
        expect(p.left + p.width / 2 <= width - 80 || p.top + p.height / 2 <= height - 84).toBe(
          true,
        );
        expect(
          Math.abs(p.left - width / 2) > width / 4 || Math.abs(p.top - height / 2) > height / 4,
        ).toBe(true);
        for (const q of slots.slice(i + 1)) {
          expect(Math.abs(p.left - q.left) >= p.width || Math.abs(p.top - q.top) >= p.height).toBe(
            true,
          );
        }
      }
    },
  );
  it('centres the first thought and leaves room between the next two', () => {
    const [first] = placeNotes(['a'], 1220, 680, {});
    expect(Math.abs(first.x - 610)).toBeLessThan(10);
    expect(Math.abs(first.y - 340)).toBeLessThan(10);
    const [a, b] = placeNotes(['a', 'b'], 1220, 680, {});
    expect(b.x - a.x).toBeGreaterThan(a.width + 44);
    expect(b.x - a.x).toBeLessThan(390);
  });
  it.each([
    [325, 500],
    [800, 375],
    [1100, 500],
    [1800, 830],
  ])('keeps automatic notes separate at %i × %i', (width, height) => {
    const ids = Array.from({ length: 24 }, (_, i) => String(i));
    for (let count = 1; count <= ids.length; count++) {
      const notes = placeNotes(ids.slice(0, count), width, height, {});
      expect(clusters(notes)).toHaveLength(0);
      for (const n of notes) {
        expect(n.x - n.width / 2).toBeGreaterThanOrEqual(0);
        expect(n.x + n.width / 2).toBeLessThanOrEqual(width);
        expect(n.y - n.height / 2).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('snaps overlapping notes alongside, keeps the pair on insertion and lets it split', () => {
    const [a, b] = placeNotes(['a', 'b'], 1200, 620, {});
    const close = { ...b, ...moveNote([a, b], 'b', a, 1200, 620) };
    expect(Math.abs(close.x - a.x) >= a.width || Math.abs(close.y - a.y) >= a.height).toBe(true);
    const pins = { a: pinNote(a, 1200, 620), b: pinNote(close, 1200, 620) };
    const result = placeNotes(['a', 'b', 'c'], 1200, 620, pins);
    expect(clusters(result)).toHaveLength(1);
    expect(clusters([result[0], result[2]])).toHaveLength(0);
    expect(clusters([a, b])).toHaveLength(0);
    expect(clusters(placeNotes(['a', 'b', 'c'], 330, 520, pins))).toHaveLength(0);
  });
});

describe('Горизонт событий', () => {
  it('сохраняет место отпускания у диска на широком поле', () => {
    const bounds = { width: 3360, height: 1310 };
    const size = peripheralNotes(1, bounds.width, bounds.height)[0];
    const place = horizonLanding(size, bounds, { x: 3190 / 3360, y: 1104 / 1310 });
    expect(place.left).toBeCloseTo(3190);
    expect(place.top).toBeCloseTo(1104);
    const corner = horizonLanding(size, bounds, { x: 1, y: 1 });
    expect(corner.left + corner.width / 2).toBeLessThanOrEqual(bounds.width);
    expect(corner.top + corner.height / 2).toBeLessThanOrEqual(bounds.height - 88);
  });

  const field = (x: number, y = 0) => horizonField({ x, y }, { x: 0, y: 0 }, 28);
  it('освещает гальку плавно и обратимо, не захватывая указатель', () => {
    expect(field(180)).toEqual({ x: 180, y: 0, light: 0, over: false });
    expect(field(103).light).toBeCloseTo(0.5);
    expect(field(29).x).toBeLessThan(28);
    expect(field(29).over).toBe(false);
    expect(field(0).light).toBe(1);
    expect(field(103).light).toBeCloseTo(0.5);
  });
  it('принимает только попадание в круг, исключая углы', () => {
    expect(field(28).over).toBe(true);
    expect(field(-20, 20).over).toBe(false);
    expect(field(0, -27).over).toBe(true);
  });
});

it('keeps old notes visible while making recently edited notes larger and brighter', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const createdAt = '2026-01-01T00:00:00Z';
  const fresh = shoreAppearance(
    noteTime({ createdAt, updatedAt: new Date(now).toISOString() }),
    now,
  );
  const week = shoreAppearance(now - 7 * 86400000, now);
  const old = shoreAppearance(noteTime({ createdAt, updatedAt: 'invalid' }), now);
  expect(noteTime({ createdAt, updatedAt: 'invalid' })).toBe(Date.parse(createdAt));
  for (const key of ['opacity', 'scale'] as const) {
    expect(fresh[key]).toBeGreaterThan(week[key]);
    expect(week[key]).toBeGreaterThan(old[key]);
    expect(old[key]).toBeGreaterThan(0);
  }
  expect(shoreAppearance(now + 1000, now)).toEqual(fresh);
});
