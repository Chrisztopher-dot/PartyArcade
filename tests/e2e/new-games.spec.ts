import { expect, test } from '@playwright/test';

test.describe('Ordbomb, Bluffa Rätt, and Pack Share QA', () => {
  test('two players launch and play Ordbomb from home screen shortcut', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    try {
      await hostPage.goto('/');
      // Verify Word Bomb & Bluff It cards appear on Home PartyBox showcase
      await expect(hostPage.getByTestId('partybox-section').getByRole('button', { name: /Word Bomb|Ordbomb/i })).toBeVisible();
      await expect(hostPage.getByTestId('partybox-section').getByRole('button', { name: /Bluff It|Bluffa Rätt/i })).toBeVisible();

      // Open Host modal pre-selected to Word Bomb
      await hostPage.getByTestId('partybox-section').getByRole('button', { name: /Word Bomb|Ordbomb/i }).click();
      await hostPage.locator('#host-player-name').fill('BombHost');
      await hostPage.getByRole('button', { name: /Skapa rum|Create Room/i }).click();

      const roomCode = (await hostPage.getByTestId('room-code-display').innerText()).trim();
      await guestPage.goto('/');
      await guestPage.getByTestId('open-join-modal').click();
      await guestPage.locator('#join-room-code').fill(roomCode);
      await guestPage.locator('#join-player-name').fill('BombGuest');
      await guestPage.getByRole('button', { name: /Anslut till rummet|Enter Room/i }).click();
      await expect(hostPage.getByTestId('player-list')).toContainText('BombGuest', { timeout: 10_000 });

      await hostPage.getByRole('button', { name: /Starta spelet|Start Game/i }).click();
      await expect(hostPage.getByText(/Runda 1 \/|Round 1 \//i)).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.getByText(/Runda 1 \/|Round 1 \//i)).toBeVisible({ timeout: 10_000 });
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });

  test('two players launch Bluffa Rätt and submit + vote on bluffs', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    try {
      await hostPage.goto('/');
      await hostPage.getByTestId('partybox-section').getByRole('button', { name: /Bluff It|Bluffa Rätt/i }).click();
      await hostPage.locator('#host-player-name').fill('BluffHost');
      await hostPage.getByRole('button', { name: /Skapa rum|Create Room/i }).click();

      const roomCode = (await hostPage.getByTestId('room-code-display').innerText()).trim();
      await guestPage.goto('/');
      await guestPage.getByTestId('open-join-modal').click();
      await guestPage.locator('#join-room-code').fill(roomCode);
      await guestPage.locator('#join-player-name').fill('BluffGuest');
      await guestPage.getByRole('button', { name: /Anslut till rummet|Enter Room/i }).click();
      await expect(hostPage.getByTestId('player-list')).toContainText('BluffGuest', { timeout: 10_000 });

      await hostPage.getByRole('button', { name: /Starta spelet|Start Game/i }).click();
      const inputPlaceholder = /Ditt falska svar|Your fake answer/i;
      await expect(hostPage.getByPlaceholder(inputPlaceholder)).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.getByPlaceholder(inputPlaceholder)).toBeVisible({ timeout: 10_000 });

      await hostPage.getByPlaceholder(inputPlaceholder).fill('Falskt Ett');
      await hostPage.getByRole('button', { name: /Lås in bluff|Lock In Bluff/i }).click();
      await guestPage.getByPlaceholder(inputPlaceholder).fill('Falskt Två');
      await guestPage.getByRole('button', { name: /Lås in bluff|Lock In Bluff/i }).click();

      // Both players should advance straight to voting stage
      await expect(hostPage.getByText(/Hitta det sanna svaret|Spot the real truth/i)).toBeVisible({
        timeout: 10_000,
      });
      await expect(guestPage.getByText(/Hitta det sanna svaret|Spot the real truth/i)).toBeVisible({
        timeout: 10_000,
      });
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });
});
