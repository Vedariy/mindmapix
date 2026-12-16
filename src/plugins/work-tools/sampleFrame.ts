// SPDX-License-Identifier: Apache-2.0
// A small synthetic frame for trying a second import without a Figma account.
export function sampleFrame(version: '7' | '8') {
  function layer(
    id: string,
    type: string,
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    color: number[],
  ) {
    const [r, g, b] = color;
    return {
      id,
      type,
      name,
      absoluteBoundingBox: { x, y, width, height },
      cornerRadius: 12,
      fills: [{ type: 'SOLID', color: { r, g, b, a: 1 } }],
    };
  }
  const text = (id: string, s: string, x: number, y: number, light = false) => ({
    ...layer(id, 'TEXT', 'Текст', x, y, 160, 24, light ? [1, 1, 1] : [0.12, 0.22, 0.26]),
    style: { fontSize: 15 },
    characters: s,
  });
  const instance = (id: string, x: number, s: string) => ({
    ...layer(id, 'INSTANCE', 'Кнопка', x, 85, 174, 48, [0.08, 0.42, 0.4]),
    componentId: '4:1',
    children: [text('I' + id + ';4:2', s, x + 14, 100, true)],
  });
  return {
    version,
    document: {
      ...layer('1:1', 'FRAME', 'Полив', 0, 0, 420, 158, [0.92, 0.96, 0.95]),
      children: [
        text('1:2', 'Дальняя грядка', 24, 42),
        instance('2:1', 24, version === '7' ? 'Запустить' : 'Начать сейчас'),
        text('1:3', 'Теплица', 222, 42),
        instance('3:1', 222, 'Запустить'),
        {
          ...layer('5:1', 'INSTANCE', 'Значок воды', 24, 14, 28, 16, [0.15, 0.6, 0.93]),
          componentId: '9:3',
        },
        { id: '4:1', type: 'COMPONENT', name: 'Общее определение кнопки' },
      ],
    },
  };
}
