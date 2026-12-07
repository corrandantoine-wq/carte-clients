// Espaces des entreprises clientes.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('../support/fixtures');

test('espace d’une entreprise cliente : sa base, son nom, son icône d’appli', async ({ page }) => {
  const modele = fs.readFileSync(path.join(__dirname, '../../entreprises/modele/index.html'), 'utf8')
    .replace('__ESPACE_JSON__', JSON.stringify({ entreprise: 'Boulangeries Martin', supabaseUrl: 'https://abcdefghijklmnopqrst.supabase.co', supabaseAnonKey: 'cle-publique' }))
    .replace('__ENTREPRISE__', 'Boulangeries Martin');
  await page.route('**/entreprises/essai/index.html', r => r.fulfill({ body: modele, contentType: 'text/html' }));
  await page.goto('/entreprises/essai/index.html');
  await expect(page.locator('#authCompany')).toHaveText('Boulangeries Martin');
  await expect(page).toHaveTitle('Carte Clients · Boulangeries Martin');
  expect(await page.evaluate(() => window.CARTE_CLIENTS_CONFIG.supabaseUrl)).toBe('https://abcdefghijklmnopqrst.supabase.co');
  expect(await page.evaluate(() => document.querySelector('link[rel=manifest]').getAttribute('href'))).toBe('/entreprises/essai/manifest.webmanifest');
});
