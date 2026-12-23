import { expect, test } from '@playwright/test';

test.describe('PartyBox real-time multiplayer sync', () => {
  test('host creates a room and a second browser context joins with the 4-letter code', async ({
    browser,
  }) => {
    const hostContext = await browser.newContext();
    const playerContext = await browser.newContext();

    const hostPage = await hostContext.newPage();
    const playerPage = await playerContext.newPage();

    try {
      // 1. Host opens PartyArcade and creates a room
      await hostPage.goto('/');
      await hostPage.getByTestId('open-host-modal').click();
      await hostPage.getByPlaceholder(/TV|Vardagsrum/i).fill('HostTV');
      await hostPage.getByRole('button', { name: /Create Room|Skapa rum/i }).click();

      const roomCodeEl = hostPage.getByTestId('room-code-display');
      await expect(roomCodeEl).toBeVisible({ timeout: 10_000 });
      const roomCode = (await roomCodeEl.innerText()).trim();
      expect(roomCode).toMatch(/^[A-Z0-9]{4}$/);

      // 2. Second browser joins using the room code
      await playerPage.goto('/');
      await playerPage.getByTestId('open-join-modal').click();
      await playerPage.locator('#join-room-code').fill(roomCode);
      await playerPage.locator('#join-player-name').fill('PlayerTwo');
      await playerPage.getByRole('button', { name: /Enter Room|Anslut till rummet/i }).click();

      await expect(playerPage.getByTestId('room-code-display')).toHaveText(roomCode, {
        timeout: 10_000,
      });

      // 3. Verify real-time sync across both browser contexts
      await expect(hostPage.getByTestId('player-list')).toContainText('PlayerTwo', {
        timeout: 10_000,
      });
      await expect(playerPage.getByTestId('player-list')).toContainText('HostTV', {
        timeout: 10_000,
      });
    } finally {
      await hostContext.close();
      await playerContext.close();
    }
  });
});
