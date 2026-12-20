// SPDX-License-Identifier: MIT
import { expect, it } from 'vitest';
import { horizonZone } from '../../components/dashboard/horizonZone';
import {
  countAt,
  maxNotes,
  phrase,
  progressAt,
  shorePoints,
} from '../../components/dashboard/shoreModel';

it('supports every density from five to five hundred with distinct phrases', () => {
  expect(countAt(0)).toBe(5);
  expect(countAt(1)).toBe(500);
  for (let i = 5; i <= maxNotes; i++) expect(countAt(progressAt(i))).toBe(i);
  expect(new Set(Array.from({ length: maxNotes }, (_, i) => phrase(i))).size).toBe(maxNotes);
});

it.each([
  [2116, 1345],
  [1060, 700],
  [390, 844],
])('leaves the disc clear at %i × %i and keeps the same positions on replay', (width, height) => {
  const zone = horizonZone(width, height);
  const points = shorePoints(width, height - 66);
  expect(points).toHaveLength(maxNotes);
  expect(shorePoints(width, height - 66)).toEqual(points);
  for (const p of points) {
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0);
    expect(Math.hypot(p.x - zone.x, p.y + 54 - zone.y)).toBeGreaterThanOrEqual(zone.radius);
  }
});

it.each([
  [2116, 1345],
  [1060, 700],
  [390, 844],
])('keeps all islands stable and outside the horizon at %i × %i', (w, h) => {
  const zone = horizonZone(w, h);
  const points = shorePoints(w, h - 66, true);
  expect(points).toEqual(shorePoints(w, h - 66, true));
  expect(new Set(points.map((p) => [p.x, p.y].join(','))).size).toEqual(500);
  expect(
    points.every(
      (p) => p.x > 0 && p.y > 0 && Math.hypot(p.x - zone.x, p.y + 54 - zone.y) >= zone.radius,
    ),
  ).toBe(true);
  expect(new Set(points.map((p) => p.color)).size).toBe(10);
});
