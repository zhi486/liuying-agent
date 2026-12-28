import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { SkillManager } from './SkillManager';
import { listSkills, matchSkill } from './skills';
it('导入预览后手动启用，重新打开仍可查看和移除', async () => {
  localStorage.clear();
  const view = render(<SkillManager />);
  fireEvent.click(screen.getByText('技能'));
  fireEvent.change(await screen.findByLabelText('粘贴 SKILL.md'), {
    target: { value: '---\nname: review\ndescription: 跑步复盘\n---\n按时间分析' },
  });
  fireEvent.click(screen.getByText('预览技能'));
  expect(listSkills()).toHaveLength(0);
  fireEvent.click(screen.getByText('安装技能'));
  expect(matchSkill('跑步复盘')).toBeUndefined();
  fireEvent.click(screen.getByText('启用'));
  view.unmount();
  render(<SkillManager />);
  fireEvent.click(screen.getByText('技能'));
  expect(matchSkill('跑步复盘')?.name).toBe('review');
  fireEvent.click(await screen.findByText('移除'));
  fireEvent.click(screen.getByText('确认移除'));
  expect(listSkills()).toHaveLength(0);
});
