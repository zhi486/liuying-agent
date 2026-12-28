import { expect, test } from '@playwright/test';

for (const theme of ['morning', 'night']) {
  test(theme + ' 收敛样本仅在设计台预览', async ({ page }) => {
    await page.setViewportSize({ width: theme === 'night' ? 320 : 1100, height: 900 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.goto('/#/design/reference');
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
    await page.getByText('设计系统收敛样本', { exact: true }).click();
    const candidate = page.getByRole('region', { name: '次要正文色说明', exact: true });
    const deleteSample = page.getByRole('region', { name: '删除按钮文字对照', exact: true });
    await expect(deleteSample.locator('[data-variant="candidate"]')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    );
    await deleteSample.screenshot({ path: 'build/delete-candidate-' + theme + '.png' });
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: 800 });
      for (const large of [false, true]) {
        await page.getByLabel('大字体', { exact: true }).setChecked(large);
        const deleteButton = deleteSample.locator('[data-variant="candidate"]');
        await expect(deleteButton).toHaveCSS('font-size', large ? '16.25px' : '13px');
        const deleteReading = await deleteButton.evaluate((element) => {
          const style = getComputedStyle(element);
          const luminance = (color: string) => {
            const channels = color.match(/[\d.]+/g)!.map(Number);
            if (channels.length === 4 && channels[3] !== 1)
              throw new Error('候选动作只接受实色色对');
            return channels.slice(0, 3).reduce((sum, value, index) => {
              const channel = value / 255;
              return (
                sum +
                (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) *
                  [0.2126, 0.7152, 0.0722][index]
              );
            }, 0);
          };
          const values = [luminance(style.color), luminance(style.backgroundColor)].sort(
            (a, b) => b - a,
          );
          return {
            color: style.color,
            background: style.backgroundColor,
            ratio: (values[0] + 0.05) / (values[1] + 0.05),
          };
        });
        expect(deleteReading.ratio).toBeGreaterThanOrEqual(4.5);
        const bounds = await deleteButton.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        await test.info().attach('候选删除色对-' + width + '-' + large, {
          body: JSON.stringify(deleteReading),
          contentType: 'application/json',
        });
        const caption = candidate.locator('[data-caption-sample]');
        await expect(caption).toHaveCSS('font-size', large ? '15px' : '12px');
        await expect(candidate.getByRole('textbox')).toHaveCSS('font-size', '14px');
        const ratio = await caption.evaluate((element) => {
          const luminance = (color: string) =>
            color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number)
              .map((value) => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
              })
              .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
          const foreground = luminance(getComputedStyle(element).color);
          const background = luminance(getComputedStyle(element.parentElement!).backgroundColor);
          return (
            (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
          );
        });
        expect(ratio).toBeGreaterThanOrEqual(4.5);
        await test.info().attach(`候选字段-${theme}-${width}-${large}`, {
          body: JSON.stringify({ theme, width, large, ratio }),
          contentType: 'application/json',
        });
        await candidate.screenshot({
          path: `build/field-candidate-${theme}-${width}-${large}.png`,
        });
      }
    }
    await page.setViewportSize({ width: theme === 'night' ? 320 : 1100, height: 900 });
    await page.getByLabel('大字体', { exact: true }).check();
    await page.getByLabel('长文案', { exact: true }).check();
    for (const name of ['当前淡色说明', '次要正文色说明']) {
      const captionSample = page.getByRole('region', { name, exact: true });
      await expect(captionSample.locator('[data-caption-sample]')).toHaveCSS('font-size', '15px');
      await captionSample.screenshot({ path: `build/field-caption-${theme}-${name}.png` });
    }
    for (const name of ['中性文字＋色标', '加深同色文字']) {
      const legend = page.getByRole('region', { name, exact: true });
      await expect(legend.locator('[data-legend-label]')).toHaveCount(6);
      await expect(legend.locator('[data-legend-label]').first()).toHaveCSS('font-size', '15px');
      const ratios = await legend.locator('[data-legend-label]').evaluateAll((elements) => {
        const luminance = (color: string) =>
          color
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number)
            .map((channel) => {
              const value = channel / 255;
              return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
        return elements.map((element) => {
          const background = luminance(
            getComputedStyle(element.closest('section')!).backgroundColor,
          );
          const foreground = luminance(getComputedStyle(element).color);
          return (
            (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05)
          );
        });
      });
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
      await legend.screenshot({ path: 'build/legend-' + name + '-' + theme + '.png' });
    }
    await page.getByLabel('心率图例', { exact: true }).check();
    await expect(
      page
        .getByRole('region', { name: '中性文字＋色标', exact: true })
        .getByText('无氧动力', { exact: true }),
    ).toBeVisible();
    const sample = page.getByRole('region', { name: 'C · 易读阶梯', exact: true });
    await expect(sample.getByRole('heading', { name: '运动与语音设置' })).toHaveCSS(
      'font-size',
      '23.75px',
    );
    const input = page.getByRole('textbox', { name: 'C · 易读阶梯目标距离', exact: true });
    await input.fill('10.00 km');
    await page.getByRole('button', { name: 'C · 易读阶梯刷新预览', exact: true }).click();
    await expect(input).toHaveValue('5.00 km');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await sample.scrollIntoViewIfNeeded();
    await sample.locator('..').screenshot({ path: 'build/ds-reference-samples-' + theme + '.png' });
    await page.screenshot({ path: 'build/ds-reference-' + theme + '.png', fullPage: true });
  });
}
