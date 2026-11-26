import { act } from 'react';
import { createRoot } from 'react-dom/client';
import PageContainer from './PageContainer';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('renders one inert decoration layer before the page content', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(
      <PageContainer as="main">
        <h1>Content remains in the page layer</h1>
      </PageContainer>,
    );
  });

  const decor = container.querySelector('.theme-decor');
  const banner = container.querySelector('.theme-banner');
  const content = container.querySelector('.page-container');

  expect(container.querySelectorAll('.theme-decor')).toHaveLength(1);
  expect(banner).not.toBeNull();
  expect(banner.getAttribute('aria-hidden')).toBe('true');
  expect(banner.nextElementSibling).toBe(decor);
  expect(decor.getAttribute('aria-hidden')).toBe('true');
  expect(decor.classList.contains('pointer-events-none')).toBe(true);
  expect(decor.nextElementSibling).toBe(content);
  expect(content.textContent).toContain('Content remains in the page layer');
  expect(decor.querySelectorAll('span')).toHaveLength(3);

  act(() => root.unmount());
  container.remove();
});
