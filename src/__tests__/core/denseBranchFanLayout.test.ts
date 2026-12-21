import { describe, expect, it } from 'vitest';
import {
  computeBranchCurve,
  evalCubic,
  evalCubicTangent,
} from '../../core/geometry/bezier';
import {
  computeOrganicTextGuide,
  estimateTextWidth,
  resolveOrganicTextLeftSide,
} from '../../core/geometry/textLayout';
import { createChildNode, createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';

function evalCurveYAtX(
  curve: ReturnType<typeof computeBranchCurve>,
  targetX: number,
  isLeft: boolean,
): number | null {
  const minX = Math.min(curve.p0.x, curve.p3.x);
  const maxX = Math.max(curve.p0.x, curve.p3.x);
  if (targetX < minX + 1 || targetX > maxX - 1) return null;

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * 0.5;
    const x = evalCubic(curve, mid).x;
    if (isLeft ? x > targetX : x < targetX) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return evalCubic(curve, (lo + hi) * 0.5).y;
}

function buildDenseAsymmetricScenario(side: 1 | -1) {
  const doc = createEmptyMapDocument('Встреча');
  doc.settings.themeId = 'midnight-dark';
  const rootId = doc.rootIds[0]!;
  const root = doc.nodes[rootId]!;
  root.geometry.x = 0;
  root.geometry.y = 0;

  const sasha = createChildNode({
    doc,
    parentId: rootId,
    kind: 'organic',
    text: 'Саша',
    x: side * 220,
    y: 0,
  });
  doc.nodes[sasha.id] = sasha;
  root.childrenIds.push(sasha.id);

  const market = createChildNode({
    doc,
    parentId: sasha.id,
    kind: 'organic',
    text: 'рынок меняется',
    x: side * 420,
    y: 0,
  });
  doc.nodes[market.id] = market;
  sasha.childrenIds.push(market.id);

  const add = (parentId: string, text: string, dx: number, dy: number) => {
    const parent = doc.nodes[parentId]!;
    const n = createChildNode({
      doc,
      parentId,
      kind: 'organic',
      text,
      x: parent.geometry.x + side * dx,
      y: parent.geometry.y + dy,
    });
    doc.nodes[n.id] = n;
    parent.childrenIds.push(n.id);
    return n.id;
  };

  // 3 верхних листа + короткая ветвь «ИИ» с поддеревом + «Давит на рынок...» + «Фулстэк...» + нижнее поддерево
  const obshId = add(market.id, 'Общался с 500 соискателям', 260, -520);
  const tempyId = add(market.id, 'Изменились темпы финансирования', 290, -470);
  const cenaId = add(market.id, 'Изменилась цена ошибки', 230, -420);

  const aiId = add(market.id, 'ИИ', 130, -240);
  const hypId = add(aiId, 'Сегодня для проверки гипотезы - 1 разработчик - 3 дня', 340, -24);
  const cutsId = add(aiId, 'Сводит к тому что много сокращений', 280, 24);
  add(cutsId, '1 чел ведёт в 5 раз больше', 220, -22);
  add(cutsId, 'ЗП при этом немного больше', 220, 22);

  const davitId = add(market.id, 'Давит на рынок и на наши проекты', 280, -110);
  const gekkardId = add(davitId, 'Геккард - 1 проект', 190, -48);
  add(gekkardId, 'работали в свободном режиме', 220, -34);
  add(gekkardId, 'возникли проблемы с трансграничными', 260, 0);
  add(gekkardId, '> года', 130, 34);
  add(davitId, 'Телестор - 2 проект', 190, 0);
  const threeNewId = add(davitId, '3 новых проекта', 180, 48);
  add(threeNewId, '6 месяцев', 140, 0);

  const fullstackId = add(market.id, 'Фулстэк сегодня - норма', 240, 10);
  const fs1 = add(fullstackId, 'есть разработка', 160, -66);
  const fs2 = add(fullstackId, 'исчезла чёткая специализация', 230, -22);
  const fs3 = add(fullstackId, 'фронт проще - он на виду', 210, 22);
  const fs4 = add(fullstackId, 'бэк чуть сложнее распарсить', 230, 66);

  // Нижнее массивное поддерево (создаёт сильный вертикальный перекос вверх для 3 верхних листьев)
  const lowerId = add(market.id, 'Организационные сдвиги', 240, 260);
  const custId = add(lowerId, 'заказчики заинтересованы в функциях', 260, -60);
  add(custId, 'Руслан', 140, -22);
  add(custId, 'раньше Сергей', 160, 22);
  const procId = add(lowerId, 'процессы ускорились', 210, 40);
  add(procId, 'короткие циклы', 170, -24);
  add(procId, 'высокая плотность задач', 210, 24);
  add(lowerId, 'меньше промежуточных ролей', 230, 120);

  return {
    doc,
    rootId,
    marketId: market.id,
    obshId,
    tempyId,
    cenaId,
    aiId,
    hypId,
    davitId,
    fullstackId,
    fsLeafIds: [fs1, fs2, fs3, fs4],
    lowerId,
  };
}

describe('Dense & Steep Branch Fan Auto-Layout (Bounded Elbow + 2D Skyline)', () => {
  it.each([1, -1] as const)(
    'разводит плотный асимметричный веер без перекрестий, без наложения текста и без провала над короткой ветвью с потомками (полушарие %i)',
    (side) => {
      const scenario = buildDenseAsymmetricScenario(side);
      const editor = createEditorStore(scenario.doc);
      editor.cleanUpLayout();

      const doc = editor.store.state.doc;
      const market = doc.nodes[scenario.marketId]!;
      const orderedIds = [
        scenario.obshId,
        scenario.tempyId,
        scenario.cenaId,
        scenario.aiId,
        scenario.davitId,
        scenario.fullstackId,
      ];

      const curves = orderedIds.map((id) =>
        computeBranchCurve(
          doc.nodes[id]!,
          market,
          doc.settings.organicness,
          doc.settings.branchSteepness,
        ),
      );

      // 1. Строгая монотонность всех 6 кривых без единого перекрестия по всей ширине веера
      for (const offset of [40, 80, 120, 160, 200, 260, 320]) {
        const sampleX = market.geometry.x + side * offset;
        let prevY = Number.NEGATIVE_INFINITY;
        for (const curve of curves) {
          const y = evalCurveYAtX(curve, sampleX, side === -1);
          if (y === null) continue;
          expect(y).toBeGreaterThan(prevY + 6);
          prevY = y;
        }
      }

      // 2. Короткая ветвь с потомками («ИИ») вышла из узкого горла веера
      const aiNode = doc.nodes[scenario.aiId]!;
      const aiSpanX = Math.abs(aiNode.geometry.x - market.geometry.x);
      expect(aiSpanX).toBeGreaterThanOrEqual(170);

      // 3. Три верхних листа имеют плавную пологую полку под текст и комфортный вертикальный воздух (~55–85px)
      const obsh = doc.nodes[scenario.obshId]!;
      const tempy = doc.nodes[scenario.tempyId]!;
      const cena = doc.nodes[scenario.cenaId]!;
      const hyp = doc.nodes[scenario.hypId]!;

      const gapObshTempy = tempy.geometry.y - obsh.geometry.y;
      const gapTempyCena = cena.geometry.y - tempy.geometry.y;
      expect(gapObshTempy).toBeGreaterThanOrEqual(52);
      expect(gapObshTempy).toBeLessThanOrEqual(92);
      expect(gapTempyCena).toBeGreaterThanOrEqual(52);
      expect(gapTempyCena).toBeLessThanOrEqual(92);

      // Нет уродливой 180–200px пустой дыры между «Изменилась цена ошибки» и «Сегодня для проверки гипотезы...»
      const gapCenaToHyp = hyp.geometry.y - cena.geometry.y;
      expect(gapCenaToHyp).toBeGreaterThanOrEqual(38);
      expect(gapCenaToHyp).toBeLessThanOrEqual(125);

      // 4. Текст каждого из 3 верхних листьев целиком ложится на полку без наложения на соседние кривые
      for (let i = 0; i < 3; i++) {
        const node = doc.nodes[orderedIds[i]!]!;
        const curve = curves[i]!;
        const guide = computeOrganicTextGuide(
          node,
          market,
          curve,
          doc.settings.branchThickness,
          node.text,
          doc.nodes,
        );
        const textW = estimateTextWidth(
          node.text,
          node.style.fontSize,
          node.style.fontFamily,
          node.style.bold,
          node.style.italic,
        );
        expect(guide.shelfLength).toBeGreaterThanOrEqual(textW + 10);
        // Полка начинается после крутого вертикального ствола
        expect(guide.tStart).toBeGreaterThanOrEqual(0.36);

        // Проверяем реальные глифы ветки i против кривой верхнего соседа i - 1
        if (i > 0) {
          const upperCurve = curves[i - 1]!;
          const midTan = evalCubicTangent(curve, (guide.tStart + guide.tEnd) * 0.5);
          const leftSide = resolveOrganicTextLeftSide(curve, midTan, market.geometry.growthAngle);
          const capReach = 7 + node.style.fontSize * 0.9;
          for (let k = 0; k <= 8; k++) {
            const t = guide.tStart + ((guide.tEnd - guide.tStart) * k) / 8;
            const pt = evalCubic(curve, t);
            const tan = evalCubicTangent(curve, t);
            const readTx = leftSide ? -tan.x : tan.x;
            const readTy = leftSide ? -tan.y : tan.y;
            const capX = pt.x + readTy * capReach;
            const capY = pt.y - readTx * capReach;
            const upperY = evalCurveYAtX(upperCurve, capX, side === -1);
            if (upperY !== null) {
              expect(capY - upperY).toBeGreaterThan(8);
            }
          }
        }
      }

      // 5. Компактный веер «Фулстэк сегодня - норма» остаётся плотным (~40–55px на шаг)
      const fsYs = scenario.fsLeafIds.map((id) => doc.nodes[id]!.geometry.y);
      const fsTotalSpan = Math.max(...fsYs) - Math.min(...fsYs);
      expect(fsTotalSpan).toBeGreaterThan(110);
      expect(fsTotalSpan).toBeLessThan(175);
    },
  );

  it('плавно реагирует на настройку branchSteepness (Пологий / Баланс / Крутой) без перекрестий и без поломки коротких пологих ветвей', () => {
    const scenario = buildDenseAsymmetricScenario(1);
    const editor = createEditorStore(scenario.doc);
    editor.cleanUpLayout();
    const doc = editor.store.state.doc;
    const market = doc.nodes[scenario.marketId]!;
    const obsh = doc.nodes[scenario.obshId]!;

    const gentle = computeBranchCurve(obsh, market, 0, 0.15);
    const balanced = computeBranchCurve(obsh, market, 0, 0.45);
    const steep = computeBranchCurve(obsh, market, 0, 0.85);

    // Чем выше branchSteepness, тем круче подъём (c1.x ближе к родителю, c1.y ближе к кончику)
    expect(gentle.c1.x).toBeGreaterThan(balanced.c1.x);
    expect(balanced.c1.x).toBeGreaterThan(steep.c1.x);
    expect(gentle.c1.y).toBeGreaterThan(balanced.c1.y);
    expect(balanced.c1.y).toBeGreaterThan(steep.c1.y);
  });

  it('мягко ограничивает колено на плотных главных ветвях 1-го уровня от Центральной идеи без перекрестий', () => {
    const doc = createEmptyMapDocument('Плотный центр');
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;
    root.geometry.x = 0;
    root.geometry.y = 0;

    const labels = [
      'Длинная верхняя стратегическая ветка первого уровня',
      'Вторая длинная ветка с развёрнутым заголовком',
      'Короткая',
      'Средняя ветвь для баланса',
      'Нижняя ветка с подветками',
      'Самая нижняя длинная ветка первого уровня',
    ];
    const ids: string[] = [];
    labels.forEach((txt, idx) => {
      const n = createChildNode({
        doc,
        parentId: rootId,
        kind: 'organic',
        text: txt,
        x: 260,
        y: (idx - 2.5) * 90,
      });
      doc.nodes[n.id] = n;
      root.childrenIds.push(n.id);
      ids.push(n.id);
    });
    // Добавим левую ветвь, чтобы правая сторона сохранилась единым плотным веером
    const leftAnchor = createChildNode({
      doc,
      parentId: rootId,
      kind: 'organic',
      text: 'Левая опорная',
      x: -260,
      y: 0,
    });
    doc.nodes[leftAnchor.id] = leftAnchor;
    root.childrenIds.push(leftAnchor.id);
    for (let i = 0; i < 4; i++) {
      const sub = createChildNode({
        doc,
        parentId: leftAnchor.id,
        kind: 'organic',
        text: `Опора ${i + 1}`,
        x: -440,
        y: (i - 1.5) * 60,
      });
      doc.nodes[sub.id] = sub;
      leftAnchor.childrenIds.push(sub.id);
    }

    const editor = createEditorStore(doc);
    editor.cleanUpLayout();

    const after = editor.store.state.doc;
    const afterRoot = after.nodes[rootId]!;
    const rightCurves = ids
      .map((id) => after.nodes[id]!)
      .filter((n) => n.geometry.x > afterRoot.geometry.x)
      .sort((a, b) => a.geometry.y - b.geometry.y)
      .map((n) =>
        computeBranchCurve(n, afterRoot, after.settings.organicness, after.settings.branchSteepness),
      );

    expect(rightCurves.length).toBeGreaterThanOrEqual(4);
    for (const sampleX of [140, 200, 280]) {
      let prevY = Number.NEGATIVE_INFINITY;
      for (const c of rightCurves) {
        const y = evalCurveYAtX(c, sampleX, false);
        if (y === null) continue;
        expect(y).toBeGreaterThan(prevY + 6);
        prevY = y;
      }
    }
  });
});
