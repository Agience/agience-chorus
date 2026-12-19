import { test, expect, type Page } from '@playwright/test';

/**
 * A reminder set on the phone fires, and its notice shows in the Inbox tab, where it is snoozed and
 * then done. It waits for a real firing: the reminder is set two minutes ahead, Mantle's schedule
 * loop fires it within its minute, and the Inbox tab is read again until the notice is there.
 *
 * Signs in as the node-local `e2e-facet` account; see `signed-in.e2e.ts` for how to create it. The
 * account's Home needs one artifact to remind about.
 */
const EMAIL = process.env.FACET_E2E_EMAIL ?? 'e2e-facet';
const PASSWORD = process.env.FACET_E2E_PASSWORD;
if (!PASSWORD) {
  throw new Error('FACET_E2E_PASSWORD is not set. Set it to the e2e-facet account\'s password.');
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.locator('#identifier').fill(EMAIL);
  await page.locator('#identifier').press('Enter');
  const password = page.locator('#password');
  await expect(password).toBeVisible();
  await password.fill(PASSWORD!);
  await password.press('Enter');
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

/** Two minutes from now on the browser's own clock, as a datetime-local input takes it. */
function twoMinutesOn(page: Page): Promise<string> {
  return page.evaluate(() => {
    const at = new Date(Date.now() + 2 * 60_000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:${p(at.getMinutes())}`;
  });
}

test('a reminder fires into the phone Inbox, where it is snoozed and done', async ({ page }) => {
  test.setTimeout(6 * 60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await expect(page).toHaveURL(/\/phone$/, { timeout: 15_000 });

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  const first = page.locator('main article button').first();
  await expect(first, 'the account has no artifact on Home to remind about').toBeVisible({ timeout: 15_000 });
  await first.click();
  const title = (await page.locator('h1').first().innerText()).trim();
  expect(title).not.toBe('');

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: `More for ${title}` }).getByRole('button', { name: /^Remind me/ }).click();
  const sheet = page.getByRole('dialog', { name: `Remind me about ${title}` });
  await sheet.getByRole('radio', { name: 'Once' }).click();
  await sheet.getByLabel('When').fill(await twoMinutesOn(page));
  await sheet.getByRole('button', { name: 'Set reminder' }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();

  // The tab reads its notices when it opens: open it again until the firing's notice is listed.
  const done = page.getByRole('button', { name: `Done: ${title}` }).first();
  await expect.poll(async () => {
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
    return done.isVisible({ timeout: 5_000 }).catch(() => false);
  }, { message: 'the fired reminder\'s notice never showed in the Inbox tab', timeout: 4 * 60_000, intervals: [10_000] })
    .toBe(true);

  await page.getByRole('button', { name: `Snooze ${title}` }).first().click();
  await expect(page.getByRole('status').filter({ hasText: `Snoozed until tomorrow morning: ${title}.` })).toBeVisible();

  await page.getByRole('button', { name: `Done: ${title}` }).first().click();
  await expect(page.getByRole('status').filter({ hasText: `Done: ${title}.` })).toBeVisible();
});
