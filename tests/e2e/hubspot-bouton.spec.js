// Bouton « HubSpot » de la fiche : remplace « Compte rendu » dès que HubSpot est branché.
const { test, expect, seed, login } = require('../support/fixtures');

const client = (id, nom, hubspot_id = null) => ({ id, nom, adresse: '', code_postal: '', ville: 'Paris', telephone: '0102030405', email: '', notes: '', lat: 48.8566, lng: 2.3522, hubspot_id, code_client: null, created_by: 'u-admin' });
const FICHE = 'https://app.hubspot.com/contacts/123/company/';

test('HubSpot pas branché : « Compte rendu » garde sa place', async ({ page }) => {
  await seed(page, { clients: [client('a', 'Client A')] });
  await login(page);
  await page.click('#list li[data-id="a"]');
  await expect(page.locator('.d-actions [data-act=cr]')).toBeVisible();
  await expect(page.locator('.d-actions')).not.toContainText('HubSpot');
});

test('HubSpot branché : ouvre la fiche, et « Compte rendu » passe dans « Plus »', async ({ page }) => {
  await seed(page, { hubspotOn: true, clients: [client('a', 'Client A', '555')] });
  await login(page);
  await page.click('#list li[data-id="a"]');
  await expect(page.locator('.d-actions [data-hs-open]')).toHaveAttribute('href', FICHE + '555');
  await expect(page.locator('.d-actions .act')).toHaveCount(4);
  await expect(page.locator('.d-actions [data-act=cr]')).toHaveCount(0);
  await page.click('[data-act=more]');
  await page.click('[data-more=cr]');
  await expect(page.locator('#crDialog')).toBeVisible();
});

test('client pas encore relié : le bouton propose de le relier, puis ouvre sa fiche', async ({ page }) => {
  await seed(page, { hubspotOn: true, clients: [client('a', 'Client A')] });
  await login(page);
  await page.click('#list li[data-id="a"]');
  await page.click('.d-actions [data-act=hs-link]');
  await page.click('#hsResults [data-hs="1001"]');
  await expect(page.locator('.d-actions [data-hs-open]')).toHaveAttribute('href', FICHE + '1001');
});

test('tournée : le bouton HubSpot est aussi sur l’étape en cours', async ({ page }) => {
  await seed(page, { hubspotOn: true, clients: [client('a', 'Client A', '555')] });
  await login(page);
  await page.click('#list li[data-id="a"]');
  await page.click('[data-act=more]');
  await page.click('[data-more=tour]');
  await page.click('#backBtn');
  await page.click('#userBtn');
  await page.click('[data-action=tour]');
  await page.click('[data-tour=start]');
  await expect(page.locator('.tour-now [data-hs-open]')).toHaveAttribute('href', FICHE + '555');
});
