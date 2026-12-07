import type { MindNode, Point } from '../model/types';
import { type CubicBezier, evalCubic, evalCubicNormal } from './bezier';

export function getBranchWidths(
  parent: MindNode,
  branchThickness: [number, number, number],
): { startWidth: number; endWidth: number } {
  const [w0, w1, w2] = branchThickness;
  if (parent.kind === 'central') {
    return {
      startWidth: Math.max(8, w0),
      endWidth: Math.max(2, w1),
    };
  }
  return {
    startWidth: Math.max(2.5, w1),
    endWidth: Math.max(1.2, w2),
  };
}

export function evalBranchWidthAt(startWidth: number, endWidth: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return startWidth + (endWidth - startWidth) * Math.pow(clamped, 0.85);
}

export function computeTaperedPolygonPoints(
  curve: CubicBezier,
  startWidth: number,
  endWidth: number,
  samples = 28,
): { upper: Point[]; lower: Point[] } {
  const upper: Point[] = [];
  const lower: Point[] = [];

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const pt = evalCubic(curve, t);
    const n = evalCubicNormal(curve, t);
    const width = evalBranchWidthAt(startWidth, endWidth, t);
    const half = width * 0.5;

    upper.push({
      x: pt.x + n.x * half,
      y: pt.y + n.y * half,
    });
    lower.push({
      x: pt.x - n.x * half,
      y: pt.y - n.y * half,
    });
  }

  return { upper, lower };
}

export function computeTaperedBranchPath(
  curve: CubicBezier,
  startWidth: number,
  endWidth: number,
  samples = 28,
): string {
  const { upper, lower } = computeTaperedPolygonPoints(curve, startWidth, endWidth, samples);
  if (upper.length === 0) return '';

  const f = (n: number) => n.toFixed(2);
  const parts: string[] = [];

  parts.push(`M ${f(upper[0]!.x)} ${f(upper[0]!.y)}`);
  for (let i = 1; i < upper.length; i++) {
    parts.push(`L ${f(upper[i]!.x)} ${f(upper[i]!.y)}`);
  }

  // Выпуклый полукруглый торец кончика ветки (sweep=0 для обхода наружу вокруг P3 без зазора в узле ветвления)
  const tipLower = lower[lower.length - 1]!;
  const tipRadius = Math.max(0.6, endWidth * 0.5);
  parts.push(`A ${f(tipRadius)} ${f(tipRadius)} 0 0 0 ${f(tipLower.x)} ${f(tipLower.y)}`);

  for (let i = lower.length - 2; i >= 0; i--) {
    parts.push(`L ${f(lower[i]!.x)} ${f(lower[i]!.y)}`);
  }

  // Выпуклый полукруглый торец основания ветки (sweep=0 для бесшовной стыковки с кончиком родителя P0)
  const startUpper = upper[0]!;
  const startRadius = Math.max(1, startWidth * 0.5);
  parts.push(`A ${f(startRadius)} ${f(startRadius)} 0 0 0 ${f(startUpper.x)} ${f(startUpper.y)}`);
  parts.push('Z');

  return parts.join(' ');
}
