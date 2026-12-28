import { expect, test, type Locator } from '@playwright/test';

export async function expectOpaqueTextContrast(scope: Locator) {
  // 等待当前颜色过渡完成，不把中间半透明帧当作最终背景。
  await scope.evaluate(async (root) => {
    await Promise.all(root.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  const samples = await scope.evaluate((root) => {
    const rgb = (value: string) => {
      const match = value.match(/^rgba?\(([^)]+)\)$/);
      if (!match) throw new Error('无法解析计算颜色：' + value);
      const channels = match[1].split(',').map(Number);
      if (channels.length === 4 && channels[3] !== 1)
        throw new Error('本审计不简化半透明前景：' + value);
      return channels.slice(0, 3);
    };
    const luminance = (channels: number[]) =>
      channels.reduce((sum, channel, index) => {
        const value = channel / 255;
        return (
          sum +
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) *
            [0.2126, 0.7152, 0.0722][index]
        );
      }, 0);
    return Array.from(root.querySelectorAll('p, small, h2, h3, strong, span, label, pre'))
      .filter(
        (element) =>
          Array.from(element.childNodes).some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          ) &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === 'visible',
      )
      .map((element) => {
        const style = getComputedStyle(element);
        let background = '';
        // 找到文字后方首个实色背景，并检查其上祖先的透明效果。
        for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
          const parentStyle = getComputedStyle(ancestor);
          if (
            Number(parentStyle.opacity) !== 1 ||
            parentStyle.filter !== 'none' ||
            parentStyle.backdropFilter !== 'none' ||
            parentStyle.mixBlendMode !== 'normal'
          )
            throw new Error('文字路径存在本审计不支持的合成效果：' + element.textContent);
          if (background) continue;
          if (parentStyle.backgroundImage !== 'none')
            throw new Error('文字背景图需要独立审计：' + element.textContent);
          const color = parentStyle.backgroundColor;
          if (color === 'rgba(0, 0, 0, 0)') continue;
          rgb(color);
          background = color;
        }
        if (!background) throw new Error('未找到实色背景：' + element.textContent);
        const values = [luminance(rgb(style.color)), luminance(rgb(background))].sort(
          (a, b) => a - b,
        );
        return {
          text: element.textContent?.trim(),
          color: style.color,
          background,
          fontSize: style.fontSize,
          contrast: (values[1] + 0.05) / (values[0] + 0.05),
        };
      });
  });
  expect(samples.length, '必须采集到实际挂载的普通文字').toBeGreaterThan(0);
  await test.info().attach('普通文字实色色对', {
    body: JSON.stringify(samples, null, 2),
    contentType: 'application/json',
  });
  for (const sample of samples)
    expect.soft(sample.contrast, JSON.stringify(sample)).toBeGreaterThanOrEqual(4.5);
  return samples;
}
