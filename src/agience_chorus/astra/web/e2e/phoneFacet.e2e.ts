import { test, expect, type Page } from '@playwright/test';

/**
 * The phone Facet at a phone's width (390 px): installable (its manifest names `/phone`, standalone,
 * with icons), Home shows the workspace feed with the Ask bar and type chips, each tab opens, and
 * nothing scrolls sideways. Every control in the tab bar is at least 44 px tall.
 *
 * Signs in as the node-local `e2e-facet` account; see `signed-in.e2e.ts` for how to create it.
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

async function noSidewaysScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, 'the phone Facet scrolls sideways').toBeLessThanOrEqual(innerWidth);
}

/** Every visible control on the screen has a name and a tap area of at least 44 px. */
async function tapTargets(page: Page) {
  const bad = await page.evaluate(() => Array.from(document.querySelectorAll('button, input, textarea, select, a[href]'))
    .filter((el) => (el as HTMLElement).offsetParent !== null)
    .map((el) => {
      const r = el.getBoundingClientRect();
      const named = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('title')
        || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label') || '').toString().trim();
      return { what: el.outerHTML.slice(0, 80), small: r.height < 44 || r.width < 44, named: Boolean(named) };
    })
    .filter((c) => c.small || !c.named));
  expect(bad, 'a control under 44 px or with no name').toEqual([]);
}

test('the phone Facet installs and walks its tabs at 390 px', async ({ page, request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.start_url).toBe('/phone');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));

  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  // my.agience.ai's / on a phone is the phone Facet.
  await expect(page).toHaveURL(/\/phone$/, { timeout: 15_000 });
  await expect(page.locator('[data-facet="phone"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ask anything in / })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Show by type' }).getByRole('button', { name: 'All' })).toBeVisible();
  await noSidewaysScroll(page);

  // The Ask bar asks: the question becomes a chat in the workspace, which opens where its answer comes.
  await page.getByRole('button', { name: /^Ask anything in / }).click();
  await page.getByRole('textbox', { name: /^Ask anything in / }).fill('What is in this workspace?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('What is in this workspace?').first()).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Back' }).click();

  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Home', 'Search', 'Create', 'Inbox', 'You']) {
    const tab = nav.getByRole('button', { name, exact: true });
    const box = await tab.boundingBox();
    expect(box && box.height, `${name} is under 44 px`).toBeGreaterThanOrEqual(44);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await noSidewaysScroll(page);
  }

  // Search and an open artifact are worked by thumb: every control is named and 44 px.
  await nav.getByRole('button', { name: 'Search', exact: true }).click();
  await tapTargets(page);

  // The Inbox lists the slips waiting on the person, each with Approve and Decline at 44 px.
  await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
  await expect(page.getByText(/^(Nothing waits on you\.|Looking…)$/).or(page.getByRole('article').first())).toBeVisible();
  for (const answer of await page.getByRole('button', { name: /^(Approve|Decline)$/ }).all()) {
    expect((await answer.boundingBox())!.height, 'an answer is under 44 px').toBeGreaterThanOrEqual(44);
  }
  await noSidewaysScroll(page);

  // You shows the person's own card, which opens full screen, and Sign out.
  await nav.getByRole('button', { name: 'You', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Your card' }).getByRole('button').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('region', { name: 'Your card' }).getByRole('button').first().click();
  await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
  await noSidewaysScroll(page);
  await tapTargets(page);
  await page.getByRole('button', { name: 'Back' }).click();

  // Search asks Mantle; an artifact it finds (or the first in the feed) opens full screen and fits.
  await nav.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search everything you can read' })).toBeVisible();
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  const first = page.locator('main article button').first();
  if (await first.count()) {
    await first.click();
    await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
    await noSidewaysScroll(page);

    // Share (B-9268): the sheet shares the artifact with a person, and the share is revoked from it.
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: /^Share / });
    await expect(sheet.getByText('Who has it')).toBeVisible();
    await noSidewaysScroll(page);
    const person = `e2e-share-${Date.now()}@example.com`;
    await sheet.getByLabel('Email address').fill(person);
    await sheet.getByRole('button', { name: 'Invite', exact: true }).click();
    await sheet.getByRole('button', { name: 'Send invite' }).click();
    await expect(sheet.getByTestId('phone-share-sent')).toContainText(person);
    const share = sheet.getByTestId('phone-share-member').filter({ hasText: person });
    const revoke = share.getByRole('button', { name: 'Revoke' });
    expect((await revoke.boundingBox())?.height, 'Revoke is under 44 px').toBeGreaterThanOrEqual(44);
    await revoke.click();
    await expect(share).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Done' }).click();

    await page.getByRole('button', { name: 'Back' }).click();
  }
});
