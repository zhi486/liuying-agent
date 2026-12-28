import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const theme of ['morning', 'night']) {
  for (const phase of ['idle', 'running', 'paused', 'finished']) {
    test(theme + ' 跑步基线 ' + phase, async ({ page }) => {
      await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, phase, theme }) => {
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.session.state = phase;
          const calls: string[] = [];
          const port = {
            onmessage: null as ((event: { data: string }) => void) | null,
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              const emit = (value: unknown) =>
                queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(value) }));
              if (request.type === 'hello') {
                emit({ ...fixture, payload: { ...fixture.payload, helloId: request.id } });
                return;
              }
              calls.push(request.payload.name);
              if (request.payload.name !== 'history.query') throw new Error('禁止写入命令');
              emit({
                contractVersion: 1,
                type: 'result',
                id: request.id,
                sentAt: new Date().toISOString(),
                payload: {
                  status: 'accepted',
                  data: {
                    commandId: request.id,
                    page: 1,
                    pageSize: 10,
                    totalItems: phase === 'idle' ? 2 : 0,
                    hasNextPage: false,
                    items:
                      phase === 'idle'
                        ? [0, 1].map((index) => ({
                            id: 'baseline-run-' + index,
                            startedAt: index ? '2026-10-28T10:00:00Z' : '2026-10-29T10:00:00Z',
                            endedAt: index ? '2026-10-28T10:30:00Z' : '2026-10-29T10:30:00Z',
                            distanceMeters: 5000,
                            durationSeconds: 1800,
                            averagePaceSecPerKm: 360,
                            averageHeartRate: index ? null : 142,
                            averageCadence: 171,
                          }))
                        : [],
                  },
                },
              });
            },
          };
          Object.assign(window, { LiuyingNative: port, runningBaselineCalls: calls });
        },
        { fixture, phase, theme },
      );
      await page.goto('/#/run');
      await expect(page.getByRole('main')).toBeVisible();
      await page.evaluate((theme) => {
        if (theme === 'night') document.documentElement.style.fontSize = '20px';
      }, theme);
      const anchor =
        phase === 'idle'
          ? page.getByRole('button', { name: '开始跑步', exact: true })
          : phase === 'finished'
            ? page.getByRole('button', { name: '等待记录保存', exact: true })
            : page.getByRole('button', { name: phase === 'paused' ? '继续' : '暂停', exact: true });
      await expect(anchor).toBeVisible();
      if (phase === 'idle' || phase === 'finished') {
        await expect(anchor).toHaveCSS('color', 'rgb(7, 41, 30)');
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--run-panel-accent-ink', 'rgb(12, 45, 35)'),
        );
        await expect(anchor).toHaveCSS('color', 'rgb(12, 45, 35)');
        await page.evaluate(() =>
          document.documentElement.style.removeProperty('--run-panel-accent-ink'),
        );
        await expect(anchor).toHaveCSS('color', 'rgb(7, 41, 30)');
      }
      if (phase !== 'idle') {
        const panel = page.getByTestId(
          phase === 'finished' ? 'running-finished-scorecard' : 'running-active-console',
        );
        const labels = panel.locator(
          phase === 'running' ? 'dl:visible dt, dl:visible dd small' : 'dl:visible dt',
        );
        if (phase === 'running') {
          const paceDelta = panel.locator('section p em');
          const zoneTitle = panel.getByRole('meter').locator('strong');
          await expect(paceDelta).toHaveText('比目标慢 2 秒');
          await expect(zoneTitle).toHaveText('有氧进阶区');
          const zoneContrast = await panel.getByRole('meter').evaluate((meter) => {
            const rgba = (value: string) => {
              const channels = value.match(/[\d.]+/g)!.map(Number);
              return [...channels.slice(0, 3), channels[3] ?? 1];
            };
            const luminance = (channels: number[]) =>
              channels.slice(0, 3).reduce((sum, value, index) => {
                const channel = value / 255;
                return (
                  sum +
                  (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) *
                    [0.2126, 0.7152, 0.0722][index]
                );
              }, 0);
            let ancestor: Element | null = meter;
            while (ancestor) {
              const style = getComputedStyle(ancestor);
              if (
                style.opacity !== '1' ||
                style.filter !== 'none' ||
                style.backdropFilter !== 'none'
              )
                throw new Error('强度条对比度不简化父级透明度或滤镜');
              ancestor = ancestor.parentElement;
            }
            const base = rgba(getComputedStyle(meter).backgroundColor);
            const fillElement = meter.querySelector(':scope > span')!;
            const fillStyle = getComputedStyle(fillElement);
            if (fillStyle.backgroundImage !== 'none' || fillStyle.opacity !== '1')
              throw new Error('强度填充不是单一透明色');
            const fill = rgba(fillStyle.backgroundColor);
            if (base[3] !== 1) throw new Error('强度底板非实色');
            const filled = base
              .slice(0, 3)
              .map((value, index) => fill[index] * fill[3] + value * (1 - fill[3]));
            const title = rgba(getComputedStyle(meter.querySelector('strong')!).color);
            if (title[3] !== 1) throw new Error('强度标题非实色');
            return [base, filled].map((background) => {
              const values = [luminance(title), luminance(background)].sort((a, b) => b - a);
              return { background, ratio: (values[0] + 0.05) / (values[1] + 0.05) };
            });
          });
          for (const sample of zoneContrast) expect(sample.ratio).toBeGreaterThanOrEqual(4.5);
          await test.info().attach('强度标题两种底色对比度', {
            body: JSON.stringify(zoneContrast, null, 2),
            contentType: 'application/json',
          });
          for (const width of [320, 393]) {
            for (const size of [16, 20]) {
              await page.setViewportSize({ width, height: 800 });
              await page.evaluate((size) => {
                document.documentElement.style.fontSize = size + 'px';
              }, size);
              await expect(paceDelta).toHaveCSS('color', 'rgb(145, 231, 201)');
              await expect(zoneTitle).toHaveCSS('color', 'rgb(216, 245, 235)');
              await expect(paceDelta).toHaveCSS(
                'font-size',
                Number((size * 0.66).toFixed(2)) + 'px',
              );
              await expect(zoneTitle).toHaveCSS(
                'font-size',
                Number((size * 0.62).toFixed(2)) + 'px',
              );
              for (const label of [paceDelta, zoneTitle]) {
                const box = await label.boundingBox();
                expect(box).not.toBeNull();
                expect(box!.x).toBeGreaterThanOrEqual(0);
                expect(box!.x + box!.width).toBeLessThanOrEqual(width);
              }
            }
          }
          const units = panel.locator('dl:visible dd small');
          await expect(units).toHaveCount(3);
          expect((await units.allTextContents()).map((text) => text.trim())).toEqual([
            'km',
            'bpm',
            'spm',
          ]);
          for (const width of [320, 393]) {
            for (const size of [16, 20]) {
              await page.setViewportSize({ width, height: 800 });
              await page.evaluate((size) => {
                document.documentElement.style.fontSize = `${size}px`;
              }, size);
              for (const unit of await units.all()) {
                const bounds = await unit.boundingBox();
                const cell = await unit.locator('../..').boundingBox();
                expect(bounds).not.toBeNull();
                expect(cell).not.toBeNull();
                expect(bounds!.x).toBeGreaterThanOrEqual(cell!.x);
                expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(cell!.x + cell!.width + 1);
                await expect(unit).toHaveCSS(
                  'font-size',
                  `${size * (width === 320 ? 0.52 : 0.58)}px`,
                );
              }
            }
          }
          await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
          await page.evaluate((theme) => {
            document.documentElement.style.fontSize = theme === 'night' ? '20px' : '16px';
          }, theme);
        }
        const original = phase === 'paused' ? 'rgb(204, 200, 206)' : 'rgb(157, 154, 167)';
        expect(await labels.count()).toBeGreaterThan(0);
        for (const label of await labels.all()) await expect(label).toHaveCSS('color', original);
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--run-metric-caption', 'rgb(190, 188, 200)'),
        );
        for (const label of await labels.all())
          await expect(label).toHaveCSS(
            'color',
            phase === 'paused' ? original : 'rgb(190, 188, 200)',
          );
        await page.evaluate(() =>
          document.documentElement.style.removeProperty('--run-metric-caption'),
        );
        for (const label of await labels.all()) await expect(label).toHaveCSS('color', original);
      }
      if (phase === 'running' || phase === 'paused') {
        const stop = page.getByRole('button', { name: /结束$/ });
        const expected =
          phase === 'running'
            ? ['rgb(248, 247, 250)', 'rgb(61, 23, 22)']
            : ['rgb(19, 46, 36)', 'rgb(61, 23, 22)'];
        await expect(anchor).toHaveCSS('color', expected[0]);
        await expect(stop).toHaveCSS('color', expected[1]);
        await page.evaluate(() => {
          document.documentElement.style.setProperty(
            '--active-run-theme-text',
            'rgb(230, 230, 235)',
          );
          document.documentElement.style.setProperty(
            '--active-run-theme-danger',
            'rgb(250, 200, 195)',
          );
        });
        await expect(anchor).toHaveCSS(
          'color',
          phase === 'running' ? 'rgb(230, 230, 235)' : expected[0],
        );
        await expect(stop).toHaveCSS(
          'color',
          expected[1],
        );
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--active-run-theme-text');
          document.documentElement.style.removeProperty('--active-run-theme-danger');
        });
        await expect(anchor).toHaveCSS('color', expected[0]);
        await expect(stop).toHaveCSS('color', expected[1]);
      }
      const textPanel = page.getByTestId(
        phase === 'idle'
          ? 'running-readiness-console'
          : phase === 'finished'
            ? 'running-finished-scorecard'
            : 'running-active-console',
      );
      const contrastReadings = await textPanel.locator('dt, dd, p').evaluateAll((elements) => {
        const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
        const luminance = (color: string) => {
          const values = channels(color)
            .slice(0, 3)
            .map((value) => {
              const channel = value / 255;
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
          return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
        };
        return elements
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => {
            const style = getComputedStyle(element);
            let ancestor: Element | null = element;
            let background = '';
            while (ancestor) {
              const current = getComputedStyle(ancestor);
              if (Number(current.opacity) !== 1) throw new Error('需先合成透明度后审计文字');
              const alpha = channels(current.backgroundColor)[3] ?? 1;
              if (alpha === 1) {
                background = current.backgroundColor;
                break;
              }
              if (alpha !== 0) throw new Error('需先合成半透明背景后审计文字');
              ancestor = ancestor.parentElement;
            }
            if (!background || (channels(style.color)[3] ?? 1) !== 1)
              throw new Error('文字与背景须为可直接计算的不透明颜色');
            const values = [luminance(style.color), luminance(background)].sort((a, b) => a - b);
            return {
              text: element.textContent,
              color: style.color,
              background,
              fontSize: style.fontSize,
              contrast: (values[1] + 0.05) / (values[0] + 0.05),
            };
          });
      });
      expect(contrastReadings.length).toBeGreaterThan(0);
      await test.info().attach(`运动文字对比度-${theme}-${phase}`, {
        body: JSON.stringify(contrastReadings, null, 2),
        contentType: 'application/json',
      });
      for (const reading of contrastReadings)
        expect(reading.contrast, JSON.stringify(reading)).toBeGreaterThanOrEqual(4.5);
      if (phase !== 'idle') {
        const panel = page.getByTestId(
          phase === 'finished' ? 'running-finished-scorecard' : 'running-active-console',
        );
        const coach = panel.locator('aside');
        const text = coach.locator('p');
        await expect(coach).toHaveCSS('background-color', 'rgb(36, 35, 44)');
        await expect(text).toHaveCSS('color', 'rgb(207, 204, 214)');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--run-coach-surface', 'rgb(40, 39, 48)');
          document.documentElement.style.setProperty('--run-coach-text', 'rgb(220, 218, 225)');
        });
        await expect(coach).toHaveCSS('background-color', 'rgb(40, 39, 48)');
        await expect(text).toHaveCSS('color', 'rgb(220, 218, 225)');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--run-coach-surface');
          document.documentElement.style.removeProperty('--run-coach-text');
        });
        await expect(coach).toHaveCSS('background-color', 'rgb(36, 35, 44)');
        await expect(text).toHaveCSS('color', 'rgb(207, 204, 214)');
      }
      if (phase === 'idle') {
        const panel = page.getByTestId('running-readiness-console');
        const fields = [panel.locator('dl > div').first(), panel.locator('a').locator('..')];
        for (const field of fields)
          await expect(field).toHaveCSS('border-radius', theme === 'night' ? '15px' : '12px');
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--radius-sm', '18px'),
        );
        for (const field of fields) await expect(field).toHaveCSS('border-radius', '18px');
        await page.evaluate(() => document.documentElement.style.removeProperty('--radius-sm'));
        for (const field of fields)
          await expect(field).toHaveCSS('border-radius', theme === 'night' ? '15px' : '12px');
      }
      if (phase === 'running' || phase === 'paused') {
        const panel = page.getByTestId('running-active-console');
        const notice = panel.getByText('实时数据仅用于本次跑步，结束并确认后才会保存。', {
          exact: true,
        });
        const original = {
          text: '#f8f7fa',
          muted: '#aaa7b4',
          raised: '#292733',
          accent: '#36d39e',
          danger: '#ffc2bd',
        };
        for (const [name, value] of Object.entries(original)) {
          expect(
            await panel.evaluate(
              (element, name) =>
                getComputedStyle(element)
                  .getPropertyValue('--active-run-' + name)
                  .trim(),
              name,
            ),
          ).toBe(value);
        }
        await expect(panel).toHaveCSS(
          'background-color',
          phase === 'paused' ? 'rgb(52, 50, 55)' : 'rgb(23, 23, 31)',
        );
        await expect(notice).toHaveCSS('color', 'rgb(170, 167, 180)');
        await page.evaluate(() => {
          document.documentElement.style.setProperty(
            '--active-run-theme-muted',
            'rgb(190, 185, 200)',
          );
          document.documentElement.style.setProperty('--active-run-theme-panel', 'rgb(30, 29, 40)');
        });
        await expect(notice).toHaveCSS('color', 'rgb(190, 185, 200)');
        await expect(panel).toHaveCSS(
          'background-color',
          phase === 'paused' ? 'rgb(52, 50, 55)' : 'rgb(30, 29, 40)',
        );
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--active-run-theme-muted');
          document.documentElement.style.removeProperty('--active-run-theme-panel');
        });
        await expect(notice).toHaveCSS('color', 'rgb(170, 167, 180)');
        await expect(panel).toHaveCSS(
          'background-color',
          phase === 'paused' ? 'rgb(52, 50, 55)' : 'rgb(23, 23, 31)',
        );
        const caption =
          phase === 'paused'
            ? page.getByTestId('running-active-console').locator('dl dt').first()
            : page.getByText('/公里', { exact: true });
        await expect(caption).toHaveCSS('font-size', theme === 'night' ? '15px' : '12px');
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--text-caption', '17px'),
        );
        await expect(caption).toHaveCSS('font-size', '17px');
        await page.evaluate(() => document.documentElement.style.removeProperty('--text-caption'));
        await expect(caption).toHaveCSS('font-size', theme === 'night' ? '15px' : '12px');
      }
      if (phase === 'idle' || phase === 'finished') {
        const panel = page.getByTestId(
          phase === 'idle' ? 'running-readiness-console' : 'running-finished-scorecard',
        );
        await expect(panel).toHaveCSS('color', 'rgb(248, 247, 250)');
        await expect(panel).toHaveCSS(
          'background-color',
          phase === 'idle' ? 'rgb(41, 39, 52)' : 'rgb(23, 23, 31)',
        );
        const accentName = phase === 'idle' ? '--readiness-accent' : '--finished-accent';
        const finishStatus = panel.locator('header > span');
        if (phase === 'finished')
          await expect(finishStatus).toHaveCSS('color', 'rgb(54, 211, 158)');
        expect(
          await panel.evaluate(
            (element, name) => getComputedStyle(element).getPropertyValue(name).trim(),
            accentName,
          ),
        ).toBe('#36d39e');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--run-panel-text', 'rgb(240, 239, 242)');
          document.documentElement.style.setProperty('--run-panel-accent', 'rgb(50, 200, 150)');
        });
        await expect(panel).toHaveCSS('color', 'rgb(240, 239, 242)');
        expect(
          await panel.evaluate(
            (element, name) => getComputedStyle(element).getPropertyValue(name).trim(),
            accentName,
          ),
        ).toBe('rgb(50, 200, 150)');
        if (phase === 'idle')
          await expect(anchor).toHaveCSS('background-color', 'rgb(50, 200, 150)');
        else await expect(finishStatus).toHaveCSS('color', 'rgb(50, 200, 150)');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--run-panel-text');
          document.documentElement.style.removeProperty('--run-panel-accent');
        });
        await expect(panel).toHaveCSS('color', 'rgb(248, 247, 250)');
        if (phase === 'finished')
          await expect(finishStatus).toHaveCSS('color', 'rgb(54, 211, 158)');
        expect(
          await panel.evaluate(
            (element, name) => getComputedStyle(element).getPropertyValue(name).trim(),
            accentName,
          ),
        ).toBe('#36d39e');
      }
      if (phase === 'paused') {
        const panel = page.getByTestId('running-active-console');
        const stop = page.getByRole('button', { name: /结束$/ });
        await expect(panel).toHaveCSS('background-color', 'rgb(52, 50, 55)');
        for (const width of [320, 393]) {
          for (const size of [16, 20]) {
            await page.setViewportSize({ width, height: 800 });
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = `${size}px`;
            }, size);
            const metrics = panel.locator('dl');
            await expect(metrics.locator('dt')).toHaveCount(4);
            await expect(metrics.locator('small')).toHaveCount(2);
            const readings = await metrics.locator('dt, dd, small').evaluateAll((elements) => {
              const channels = (color: string) => color.match(/[\d.]+/g)!.map(Number);
              const luminance = (color: string) => {
                const values = channels(color)
                  .slice(0, 3)
                  .map((value) => {
                    const channel = value / 255;
                    return channel <= 0.04045
                      ? channel / 12.92
                      : ((channel + 0.055) / 1.055) ** 2.4;
                  });
                return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
              };
              return elements.map((element) => {
                const style = getComputedStyle(element);
                let ancestor: Element | null = element;
                let background = '';
                // 本组文字要求找到不透明底色，不将半透明背景误作实色计算。
                while (ancestor) {
                  const value = getComputedStyle(ancestor).backgroundColor;
                  const alpha = channels(value)[3] ?? 1;
                  if (alpha === 1) {
                    background = value;
                    break;
                  }
                  if (alpha !== 0) throw new Error('需要合成半透明背景后再审计');
                  ancestor = ancestor.parentElement;
                }
                if (!background || (channels(style.color)[3] ?? 1) !== 1)
                  throw new Error('文字或背景不是可直接计算的不透明颜色');
                const values = [luminance(style.color), luminance(background)].sort(
                  (a, b) => a - b,
                );
                return {
                  text: element.textContent,
                  color: style.color,
                  background,
                  fontSize: style.fontSize,
                  contrast: (values[1] + 0.05) / (values[0] + 0.05),
                };
              });
            });
            expect(readings).toHaveLength(10);
            for (const reading of readings)
              expect(reading.contrast, JSON.stringify(reading)).toBeGreaterThanOrEqual(4.5);
            await expect(metrics.locator('dt').first()).toHaveCSS('font-size', `${size * 0.75}px`);
            await expect(metrics.locator('dd').first()).toHaveCSS('font-size', `${size * 1.5}px`);
            await expect(metrics.locator('small').first()).toHaveCSS(
              'font-size',
              `${size * 0.65}px`,
            );
            await test.info().attach(`暂停指标-${theme}-${width}-${size}`, {
              body: JSON.stringify(readings, null, 2),
              contentType: 'application/json',
            });
            await metrics.scrollIntoViewIfNeeded();
            await page.screenshot({
              path: `build/ds-paused-metrics-${theme}-${width}-${size}.png`,
            });
            for (const height of [800, 460]) {
              await page.setViewportSize({ width, height });
              const notice = panel.getByText('实时数据仅用于本次跑步，结束并确认后才会保存。', {
                exact: true,
              });
              await notice.scrollIntoViewIfNeeded();
              await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
              const bounds = await notice.boundingBox();
              const controls = await anchor.locator('..').boundingBox();
              expect(bounds).not.toBeNull();
              expect(controls).not.toBeNull();
              expect(bounds!.y).toBeGreaterThanOrEqual(0);
              expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(controls!.y);
              await page.screenshot({
                path: `build/ds-paused-notice-${theme}-${width}-${size}-${height}.png`,
              });
            }
          }
        }
        for (const button of [anchor, stop]) {
          const contrast = await button.evaluate((element) => {
            const style = getComputedStyle(element);
            const luminance = (color: string) => {
              const channels = color
                .match(/[\d.]+/g)!
                .slice(0, 3)
                .map(Number)
                .map((value) => {
                  const channel = value / 255;
                  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
                });
              return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
            };
            const values = [luminance(style.color), luminance(style.backgroundColor)].sort(
              (a, b) => a - b,
            );
            return (values[1] + 0.05) / (values[0] + 0.05);
          });
          expect(contrast).toBeGreaterThanOrEqual(4.5);
        }
        await expect(anchor).toHaveCSS('background-color', 'rgb(37, 196, 139)');
        await expect(anchor).toHaveCSS('color', 'rgb(19, 46, 36)');
        await expect(stop).toHaveCSS('background-color', 'rgb(255, 120, 114)');
        await expect(stop).toHaveCSS('color', 'rgb(61, 23, 22)');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--run-paused-action', 'rgb(40, 190, 135)');
          document.documentElement.style.setProperty('--run-paused-danger', 'rgb(250, 115, 110)');
        });
        await expect(anchor).toHaveCSS('background-color', 'rgb(40, 190, 135)');
        await expect(stop).toHaveCSS('background-color', 'rgb(250, 115, 110)');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--run-paused-action');
          document.documentElement.style.removeProperty('--run-paused-danger');
        });
        await expect(anchor).toHaveCSS('background-color', 'rgb(37, 196, 139)');
        await expect(stop).toHaveCSS('background-color', 'rgb(255, 120, 114)');
      }
      if (phase !== 'finished') {
        const heading = page.getByTestId('running-readiness-console').getByRole('heading');
        const control = phase === 'idle' ? heading : anchor;
        await expect(control).toHaveCSS('font-weight', '720');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--weight-heading', '600');
          document.documentElement.style.setProperty('--focus-ring-width', '4px');
          document.documentElement.style.setProperty('--radius-round', '100px');
        });
        await expect(control).toHaveCSS('font-weight', '600');
        await anchor.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(anchor).toBeFocused();
        await expect(anchor).toHaveCSS('outline-width', '4px');
        if (phase === 'idle') {
          await expect(anchor).toHaveCSS('outline-offset', '3px');
          await page.evaluate(() =>
            document.documentElement.style.setProperty('--focus-ring-offset', '5px'),
          );
          await expect(anchor).toHaveCSS('outline-offset', '5px');
          await page.evaluate(() =>
            document.documentElement.style.removeProperty('--focus-ring-offset'),
          );
          await expect(anchor).toHaveCSS('outline-offset', '3px');
          await expect(
            page.getByTestId('running-readiness-console').locator('header > span'),
          ).toHaveCSS('border-radius', '100px');
        }
        await page.evaluate(() => {
          for (const name of ['--weight-heading', '--focus-ring-width', '--radius-round'])
            document.documentElement.style.removeProperty(name);
        });
        await expect(control).toHaveCSS('font-weight', '720');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: 'build/ds-run-' + phase + '-' + theme + '.png',
        fullPage: true,
      });
      if (phase === 'finished') {
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--control-min', '60px');
          document.documentElement.style.setProperty('--weight-heading', '600');
        });
        await expect(anchor).toHaveCSS('min-height', '60px');
        await expect(anchor).toHaveCSS('font-weight', '600');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--control-min');
          document.documentElement.style.removeProperty('--weight-heading');
        });
      }
      if (phase === 'running' || phase === 'paused') {
        const stop = page.getByRole('button', { name: /结束$/ });
        await stop.click();
        await expect(stop).toHaveAttribute('data-holding', 'false');
        for (const width of [320, 393]) {
          for (const size of [16, 20]) {
            for (const height of [800, 460]) {
              await page.setViewportSize({ width, height });
              await page.evaluate((fontSize) => {
                document.documentElement.style.fontSize = `${fontSize}px`;
              }, size);
              await stop.scrollIntoViewIfNeeded();
              await expect(stop).toBeInViewport();
              await stop.focus();
              await page.keyboard.down('Enter');
              await expect(stop.locator('circle')).toBeVisible();
              await page.keyboard.up('Enter');
              await expect(stop).toHaveAttribute('data-holding', 'false');
              await expect(stop).toBeFocused();
              expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            }
          }
        }
      }
      expect(
        await page.evaluate(
          () => (window as Window & { runningBaselineCalls: string[] }).runningBaselineCalls,
        ),
      ).toEqual([]);
      await page.goto('/#/history');
      await expect(page.getByRole('heading', { name: '跑步记录', exact: true })).toHaveCount(1);
      const demo = page.getByRole('link', { name: '演示记录', exact: true });
      await page.keyboard.press('Tab');
      await demo.focus();
      await expect(demo).toHaveCSS('outline-offset', '3px');
      await page.evaluate(() =>
        document.documentElement.style.setProperty('--focus-ring-offset', '5px'),
      );
      await expect(demo).toHaveCSS('outline-offset', '5px');
      await page.evaluate(() =>
        document.documentElement.style.removeProperty('--focus-ring-offset'),
      );
      await expect(demo).toHaveCSS('outline-offset', '3px');
      if (phase === 'idle') {
        await expect(page.getByText('2 次跑步', { exact: true })).toBeVisible();
        const summary = page.getByRole('link', { name: /查看 .*跑步总结，5.00 公里/ }).first();
        const colors = [
          [summary, 'text', 'rgb(244, 248, 246)'],
          [summary.getByText('最近一次', { exact: true }), 'label', 'rgb(199, 222, 214)'],
          [summary.locator('time'), 'time', 'rgb(184, 200, 194)'],
          [summary.getByText('公里', { exact: true }), 'unit', 'rgb(199, 213, 208)'],
          [summary.locator('small').first(), 'caption', 'rgb(187, 203, 197)'],
          [summary.getByText('查看跑步总结', { exact: true }), 'action', 'rgb(220, 232, 227)'],
        ] as const;
        await expect(summary).toHaveCSS('background-color', 'rgb(24, 35, 33)');
        for (const [element, name, original] of colors) {
          await expect(element).toHaveCSS('color', original);
          await page.evaluate((name) => {
            document.documentElement.style.setProperty(
              '--history-summary-' + name,
              'rgb(230, 235, 232)',
            );
          }, name);
          await expect(element).toHaveCSS('color', 'rgb(230, 235, 232)');
          await page.evaluate(
            (name) => document.documentElement.style.removeProperty('--history-summary-' + name),
            name,
          );
          await expect(element).toHaveCSS('color', original);
        }
        await page.evaluate(() =>
          document.documentElement.style.setProperty(
            '--history-summary-surface',
            'rgb(30, 40, 38)',
          ),
        );
        await expect(summary).toHaveCSS('background-color', 'rgb(30, 40, 38)');
        await page.evaluate(() =>
          document.documentElement.style.removeProperty('--history-summary-surface'),
        );
        await expect(summary).toHaveCSS('background-color', 'rgb(24, 35, 33)');
        await expect(page.getByText('5.00', { exact: true }).first()).toBeVisible();
        const heading = page.getByRole('heading', { name: '更早记录', exact: true });
        await expect(heading).toHaveCSS('font-weight', '720');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--text-section-title', '22px');
          document.documentElement.style.setProperty('--weight-heading', '600');
        });
        await expect(heading).toHaveCSS('font-size', '22px');
        await expect(heading).toHaveCSS('font-weight', '600');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--text-section-title');
          document.documentElement.style.removeProperty('--weight-heading');
        });
      } else {
        await expect(page.getByRole('heading', { name: '还没有跑步记录' })).toBeVisible();
      }
      if (phase === 'idle' || phase === 'finished') {
        for (const width of [320, 393]) {
          await page.setViewportSize({ width, height: 800 });
          for (const fontSize of [16, 20]) {
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = `${size}px`;
            }, fontSize);
            const caption =
              phase === 'idle'
                ? page.getByText('查看跑步总结', { exact: true })
                : page.getByRole('status').locator('p').last();
            await expect(caption).toHaveCSS('font-size', `${fontSize * 0.75}px`);
            if (phase === 'finished') {
              await expect(caption).toHaveCSS(
                'line-height',
                `${Number((fontSize * 0.75 * 1.65).toFixed(2))}px`,
              );
            } else {
              await expect(page.getByRole('heading', { name: '更早记录', exact: true })).toHaveCSS(
                'font-size',
                `${fontSize}px`,
              );
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `build/ds-history-${phase === 'idle' ? 'records' : 'empty'}-${theme}-${width}-${fontSize}.png`,
              fullPage: true,
            });
          }
        }
      }
    });
  }
}
