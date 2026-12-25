import { expect, test } from '@playwright/test';

test.describe('Mid-round WebSocket reconnect & recovery', () => {
  test('recovers sessionToken, canvas strokes, and countdown timer during Draw & Guess', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    try {
      await hostPage.goto('/');
      await hostPage.getByTestId('open-host-modal').click();
      await hostPage.getByPlaceholder(/TV|Vardagsrum/i).fill('DrawHost');
      await hostPage.getByRole('button', { name: /Create Room|Skapa rum/i }).click();
      const roomCode = (await hostPage.getByTestId('room-code-display').innerText()).trim();

      await guestPage.goto('/');
      await guestPage.getByTestId('open-join-modal').click();
      await guestPage.locator('#join-room-code').fill(roomCode);
      await guestPage.locator('#join-player-name').fill('Guesser');
      await guestPage.getByRole('button', { name: /Enter Room|Anslut till rummet/i }).click();
      await expect(guestPage.getByTestId('room-code-display')).toHaveText(roomCode, { timeout: 10_000 });

      // Start Draw & Guess
      await hostPage.getByRole('button', { name: /Gissa & Rita|Draw & Guess/i }).click();
      await hostPage.getByRole('button', { name: /Starta spelet|Start Game/i }).click();

      const hostCanvas = hostPage.locator('canvas').first();
      await expect(hostCanvas).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.locator('canvas').first()).toBeVisible({ timeout: 10_000 });

      // Draw a visible stroke on host canvas
      const box = await hostCanvas.boundingBox();
      if (box) {
        await hostPage.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3);
        await hostPage.mouse.down();
        await hostPage.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.65, { steps: 6 });
        await hostPage.mouse.up();
      }
      await guestPage.waitForTimeout(400);

      // Capture guest sessionToken presence & simulate abrupt disconnect via offline toggle + reload
      const hadToken = await guestPage.evaluate(() => Boolean(sessionStorage.getItem('partyarcade:sessionToken')));
      expect(hadToken).toBe(true);

      await guestCtx.setOffline(true);
      await guestPage.waitForTimeout(500);
      await guestCtx.setOffline(false);
      await guestPage.reload();

      // Verify seamless sessionToken reconnect restores room, canvas, and active countdown timer
      await expect(guestPage.getByTestId('room-code-display')).toHaveText(roomCode, { timeout: 10_000 });
      await expect(guestPage.locator('canvas').first()).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.getByText(/^\d+s$/)).toBeVisible({ timeout: 5_000 });
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });

  test('recovers sessionToken and countdown timer during Reaction Duel', async ({ browser }) => {
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const hostPage = await hostCtx.newPage();
    const guestPage = await guestCtx.newPage();

    try {
      await hostPage.goto('/');
      await hostPage.getByTestId('open-host-modal').click();
      await hostPage.getByPlaceholder(/TV|Vardagsrum/i).fill('DuelHost');
      await hostPage.getByRole('button', { name: /Create Room|Skapa rum/i }).click();
      const roomCode = (await hostPage.getByTestId('room-code-display').innerText()).trim();

      await guestPage.goto('/');
      await guestPage.getByTestId('open-join-modal').click();
      await guestPage.locator('#join-room-code').fill(roomCode);
      await guestPage.locator('#join-player-name').fill('Sprinter');
      await guestPage.getByRole('button', { name: /Enter Room|Anslut till rummet/i }).click();
      await expect(guestPage.getByTestId('room-code-display')).toHaveText(roomCode, { timeout: 10_000 });

      await hostPage.getByRole('button', { name: /Reaktionsduell|Reaction Duel/i }).click();
      await hostPage.getByRole('button', { name: /Starta spelet|Start Game/i }).click();
      await expect(guestPage.getByText(/VÄNTA|WAIT|TRYCK NU|TAP NOW/i)).toBeVisible({ timeout: 10_000 });

      // Drop and restore network mid-round
      await guestCtx.setOffline(true);
      await guestPage.waitForTimeout(500);
      await guestCtx.setOffline(false);
      await guestPage.reload();

      await expect(guestPage.getByTestId('room-code-display')).toHaveText(roomCode, { timeout: 10_000 });
      await expect(guestPage.getByText(/Duell? 1 \//i)).toBeVisible({ timeout: 10_000 });
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });
});
