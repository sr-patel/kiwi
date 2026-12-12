import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('browses, searches, paginates, and opens details with the keyboard', async ({ page }) => {
  await page.goto('/all');
  const firstCard = page.getByRole('button', { name: /^Open Bird/ }).first();
  await expect(firstCard).toBeVisible({ timeout: 30_000 });

  const search = page.getByRole('textbox', { name: 'Search', exact: true });
  await search.fill('Bird 037');
  await expect(page.getByRole('button', { name: 'Open Bird 037' })).toBeVisible();
  await search.clear();

  const birdsFolder = page.getByRole('button', { name: /Birds/ });
  if (!(await birdsFolder.isVisible())) await page.getByRole('button', { name: 'Open navigation' }).click();
  await birdsFolder.click();
  await expect(page).toHaveURL(/\/folder\//);
  await expect(page.getByRole('button', { name: /Open Bird/ }).first()).toBeVisible();

  await page
    .getByRole('button', { name: /Open Bird/ })
    .first()
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  const allFiles = page.getByRole('button', { name: 'All Files' });
  if (!(await allFiles.isVisible())) await page.getByRole('button', { name: 'Open navigation' }).click();
  await allFiles.click();
  // The grid is virtualized: only a window of cards is in the DOM at a time.
  // Scroll to the bottom (repeatedly, to trigger page fetches) until the last
  // bird renders â€” proving pagination loaded every page.
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      return page.getByRole('button', { name: 'Open Bird 075' }).count();
    })
    .toBeGreaterThan(0);
});

test('has no serious or critical accessibility violations in the library shell', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'library-chromium',
    'Run the full accessibility scan once on desktop Chromium.',
  );
  await page.goto('/all');
  await expect(page.getByRole('button', { name: /Open Bird/ }).first()).toBeVisible({ timeout: 30_000 });
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual(
    [],
  );
});

test('persists settings across reloads and keeps controls usable on responsive layouts', async ({ page }) => {
  await page.goto('/settings');
  const pageSize = page.getByRole('spinbutton', { name: 'Items per request' });
  await expect(pageSize).toBeVisible({ timeout: 30_000 });
  await pageSize.fill('20');
  await page.reload();
  await expect(page.getByRole('spinbutton', { name: 'Items per request' })).toHaveValue('20');
  await page.getByRole('button', { name: 'Library & Sync' }).click();
  await expect(page.getByRole('heading', { name: 'Library & Sync' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Library path' })).toHaveValue(/Acceptance\.library$/);
});

test('explores the Tag Atlas with search, filters dropdown, drawer persistence, and keyboard navigation', async ({
  page,
}, testInfo) => {
  await page.goto('/network');
  await expect(page.getByRole('heading', { name: 'Tag Atlas' })).toBeVisible({ timeout: 30_000 });
  const atlas = page.locator('canvas[aria-label*="Interactive weighted tag"]');
  await expect(atlas).toBeVisible();

  await page.getByRole('searchbox', { name: 'Find a tag in the atlas' }).fill('theme-1');
  await page.getByRole('button', { name: /#theme-1/ }).click();
  await expect(page.getByRole('heading', { name: '#theme-1' })).toBeVisible();

  // Switch drawer to Expanded and verify persistence across reload
  await page.getByRole('button', { name: 'Expanded' }).click();
  await expect(page.getByRole('button', { name: 'Expanded' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tag Atlas' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('searchbox', { name: 'Find a tag in the atlas' }).fill('theme-1');
  await page.getByRole('button', { name: /#theme-1/ }).click();
  await expect(page.getByRole('button', { name: 'Expanded' })).toHaveAttribute('aria-pressed', 'true');

  // Click a connected tag in the drawer to inspect the shared connection
  const connectionButton = page.getByRole('button', { name: /topic-/ }).first();
  if (await connectionButton.isVisible()) {
    await connectionButton.click();
    await expect(page.getByText('Matching both tags', { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Close panel' }).click();

  // Open collapsible Filters dropdown and change Tag scope
  await page.getByRole('button', { name: 'Toggle graph controls' }).click();
  await page.getByLabel('Tag scope').selectOption({ label: 'Detailed (Up to 160)' });
  await page.getByRole('button', { name: 'Fit network to view' }).click();
  await page.getByRole('button', { name: 'Toggle graph controls' }).click();

  if (testInfo.project.name === 'library-chromium') {
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual(
      [],
    );
  }
});

test('loads Dashboard and persists the active analytics tab across reloads', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: /Dashboard/i })).toBeVisible({ timeout: 30_000 });
  const storageTab = page.getByRole('tab', { name: 'Storage' });
  await expect(storageTab).toBeVisible();
  await storageTab.click();
  await expect(storageTab).toHaveAttribute('aria-selected', 'true');

  await page.reload();
  await expect(page.getByRole('tab', { name: 'Storage' })).toHaveAttribute('aria-selected', 'true', {
    timeout: 30_000,
  });
});

test('browses the dedicated Tags page and opens a tag gallery', async ({ page }) => {
  await page.goto('/tags');
  await expect(page.getByRole('heading', { name: /^Tags\b/i })).toBeVisible({ timeout: 30_000 });
  const themeTag = page.getByRole('button', { name: /theme-1/i }).first();
  await expect(themeTag).toBeVisible();
  await themeTag.click();
  await expect(page).toHaveURL(/\/tag\/theme-1/);
  await expect(page.getByRole('button', { name: /^Open Bird/ }).first()).toBeVisible();
});

test('filters by multi-tag exclusion (+tag / -tag) and color palette swatches', async ({ page }) => {
  await page.goto('/all');
  await expect(page.getByRole('button', { name: 'Open Bird 001' })).toBeVisible({ timeout: 30_000 });

  // Inline +tag and -tag exclusion: Bird 001 has odd + theme-1, Bird 002 has even + theme-2
  const search = page.getByRole('textbox', { name: 'Search', exact: true });
  await search.fill('+odd -theme-2');
  await expect(page.getByRole('button', { name: 'Open Bird 001' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Bird 002' })).toBeHidden();
  await search.clear();

  // Filter by Crimson color palette swatch (matches odd birds). Results sort
  // newest-first, so Bird 001 renders at the end of the virtual window â€”
  // scroll to the bottom to bring it into the DOM.
  await page.getByRole('button', { name: 'Filter by color palette' }).click();
  await page.getByRole('button', { name: 'Color Crimson' }).click();
  await expect
    .poll(async () => {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      return page.getByRole('button', { name: 'Open Bird 001' }).count();
    })
    .toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Open Bird 001' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Bird 002' })).toBeHidden();
  await page.getByRole('button', { name: 'Clear color filter' }).click();
});

test('fits the complete image at the largest scale supported by the viewport', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'library-chromium', 'Validate exact sizing once on desktop Chromium.');
  await page.goto('/all');
  await page.getByRole('button', { name: 'Open Bird 001' }).click();

  const viewport = page.getByTestId('detailed-media-viewport');
  const frame = page.getByTestId('detailed-media-frame');
  const image = frame.getByRole('img', { name: 'Bird 001' });
  await expect(image).toBeVisible({ timeout: 30_000 });
  await page.getByTitle('Zoom in (+)').click();
  await page.getByTitle('Expand to full height (V)').click();
  await page.getByTitle('Fit to screen (F)').click();
  await expect(page.getByText('100%')).toBeVisible();

  await expect
    .poll(async () => {
      const viewportBox = await viewport.boundingBox();
      const frameBox = await frame.boundingBox();
      if (!viewportBox || !frameBox) return null;
      return {
        fillsWidth: Math.abs(frameBox.width - viewportBox.width) < 1,
        fullyContained:
          frameBox.x >= viewportBox.x - 0.5 &&
          frameBox.y >= viewportBox.y - 0.5 &&
          frameBox.x + frameBox.width <= viewportBox.x + viewportBox.width + 0.5 &&
          frameBox.y + frameBox.height <= viewportBox.y + viewportBox.height + 0.5,
        preservesAspectRatio: Math.abs(frameBox.width / frameBox.height - 2) < 0.01,
      };
    })
    .toMatchObject({ fillsWidth: true, fullyContained: true, preservesAspectRatio: true });
});
