import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { App } from './App';

describe('App', () => {
  it('渲染以简洁对话为入口的应用外壳', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: '今天想聊什么？' })).toBeVisible();
    expect(screen.getByRole('link', { name: '流萤，切换到跑步' })).toHaveAttribute('href', '#/run');
  });
});
