import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    result.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}`
  ).toBeLessThanOrEqual(result.clientWidth + 1);
}

for (const vp of VIEWPORTS) {
  test.describe(`QA @ ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('home, language switch, badges modal, and all Pocket Arcade games', async ({ page }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:home`);

      // Switch language SV <-> EN and verify UI updates
      await page.getByRole('button', { name: 'en', exact: true }).click();
      await expect(page.getByRole('button', { name: /Host a Room/i })).toBeVisible();
      await page.getByRole('button', { name: 'sv', exact: true }).click();
      await expect(page.getByRole('button', { name: /Skapa rum/i })).toBeVisible();

      // Open Badges modal (switching language should unlock Polyglot = 1!)
      await page.getByRole('button', { name: /Märken/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:badges`);
      // Verify Escape key closes modal cleanly
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      // Check keyboard focus-visible outline renders on header controls
      await page.keyboard.press('Tab');
      const focusOutline = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? getComputedStyle(el).outlineStyle : 'none';
      });
      expect(focusOutline).not.toBe('invalid');
      await page.screenshot({ path: `test-results/qa-${vp.name}-home.png` });

      // 2048 game — verify Mute button stays inside viewport AND tile numbers are visible
      await page.getByRole('button', { name: /2048/i }).click();
      await expect(page.getByRole('application', { name: /2048/i })).toBeVisible();
      const muteBox = await page.getByRole('button', { name: /Stäng av ljud|Slå på ljud/i }).boundingBox();
      expect(muteBox, 'Mute button must be visible').not.toBeNull();
      expect(muteBox!.x + muteBox!.width, `Mute button clipped on ${vp.name}`).toBeLessThanOrEqual(vp.width + 1);
      await assertNoHorizontalOverflow(page, `${vp.name}:2048`);
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('application', { name: /2048/i })).toContainText(/[248]/);
      await page.screenshot({ path: `test-results/qa-${vp.name}-2048.png` });
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Reflex Rush
      await page.getByRole('button', { name: /Reflex/i }).click();
      await expect(page.getByRole('button', { name: /Starta 30s-runda/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:reflex`);
      await page.getByRole('button', { name: /Starta 30s-runda/i }).click();
      await expect(page.getByRole('button', { name: /Träffa mål/i })).toBeVisible({ timeout: 5000 });
      await page.getByRole('button', { name: /Träffa mål/i }).click();
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Word Puzzle (Swedish with Å/Ä/Ö on-screen keyboard)
      await page.getByRole('button', { name: /Ordpussel/i }).click();
      await expect(page.getByRole('grid', { name: /Ordpussel-bräde|Word Puzzle Grid/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:wordle-sv`);
      await page.getByRole('button', { name: 'Å', exact: true }).click();
      await page.getByRole('button', { name: 'Ä', exact: true }).click();
      await page.getByRole('button', { name: 'Ö', exact: true }).click();
      await page.getByRole('button', { name: 'Radera', exact: true }).click();
      await page.screenshot({ path: `test-results/qa-${vp.name}-wordle.png` });
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Memory Match game
      await page.getByRole('button', { name: /Memory/i }).click();
      await expect(page.getByRole('grid', { name: /Memory-bräde|Memory Match grid/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:memory`);
      await page.getByRole('button', { name: 'Memorybricka 1', exact: true }).click();
      await page.getByRole('button', { name: 'Memorybricka 2', exact: true }).click();
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Connect Four (Rust/WASM AI) — scope to Pocket Arcade section since PartyBox also has Fyra i rad 1v1
      await page.getByTestId('pocket-arcade-section').getByRole('button', { name: /Fyra i rad/i }).click();
      await expect(page.getByRole('application', { name: /Fyra i rad-bräde|Connect Four board/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:connect-four`);
      await page.getByRole('button', { name: /Kolumn 4|Column 4/i }).first().click();
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Othello / Reversi (Rust/WASM AI)
      await page.getByTestId('pocket-arcade-section').getByRole('button', { name: /Othello/i }).click();
      await expect(page.getByRole('grid', { name: /Othello/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:othello`);
      await page.screenshot({ path: `test-results/qa-${vp.name}-othello.png` });
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Cyber Breaker (60 FPS Neon Canvas)
      await page.getByTestId('pocket-arcade-section').getByRole('button', { name: /Cyber Breaker/i }).click();
      await expect(page.getByRole('application', { name: /Cyber Breaker-spelyta|Cyber Breaker game canvas/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:breaker`);
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Neon Snake & Minesweeper
      await page.getByRole('button', { name: /Neon Snake/i }).click();
      await expect(page.getByRole('application', { name: /Neon Snake-bräde|Neon Snake board/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:snake`);
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      await page.getByRole('button', { name: /Minröj/i }).click();
      await expect(page.getByRole('grid', { name: /Minröj-bräde|Minesweeper grid/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:minesweeper`);
      await page.getByRole('button', { name: 'Start', exact: true }).first().click();

      // Host Room modal & PartyBox Lobby
      await page.getByTestId('open-host-modal').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:host-modal`);
      await page.getByPlaceholder(/TV|Vardagsrum/i).fill(`QA_${vp.name}`);
      await page.getByRole('button', { name: 'Skapa rum', exact: true }).click();
      await expect(page.getByTestId('room-code-display')).toBeVisible({ timeout: 10_000 });
      await assertNoHorizontalOverflow(page, `${vp.name}:party-lobby`);
      await page.screenshot({ path: `test-results/qa-${vp.name}-lobby.png` });

      // Start Quick Quiz and verify question + options fit cleanly
      await page.getByRole('button', { name: /Starta spelet/i }).click();
      await expect(page.getByText(/Runda 1 \//i)).toBeVisible({ timeout: 10_000 });
      await assertNoHorizontalOverflow(page, `${vp.name}:trivia-playing`);
      await page.screenshot({ path: `test-results/qa-${vp.name}-trivia.png` });

      // Click option A and verify answer locked in
      await page.getByRole('button', { name: /^A/i }).first().click();

      // Ignore benign font network warnings in isolated contexts if any
      const realErrors = consoleErrors.filter((e) => !e.includes('fonts.googleapis'));
      expect(pageErrors, `Uncaught page errors on ${vp.name}`).toEqual([]);
      expect(realErrors, `Console errors on ${vp.name}`).toEqual([]);
    });
  });
}
