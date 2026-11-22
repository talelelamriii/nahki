/**
 * Rapport de l'objectif 4 : captures d'écran, tests multi-navigateurs et audit Lighthouse.
 *
 * Prérequis (une fois) :  npm i -D lighthouse puppeteer-core chrome-launcher
 * Puis :                  npm run build
 *                         node scripts/rapport/captures.mjs
 *
 * Le script démarre le serveur de production (port 4173), utilise le Chrome et l'Edge
 * installés sur l'ordinateur, et écrit tout dans le dossier rapport/ :
 *   rapport/captures/*.jpg   les figures du rapport
 *   rapport/lighthouse/*.html les rapports Lighthouse complets
 *   rapport/resultats.json   scores, tests et poids du build
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';

const PORT = 4173;
const BASE = `http://localhost:${PORT}`;
const SORTIE = 'rapport';
const CAPTURES = join(SORTIE, 'captures');
const LH = join(SORTIE, 'lighthouse');
for (const d of [SORTIE, CAPTURES, LH]) mkdirSync(d, { recursive: true });

const resultats = { date: new Date().toISOString(), captures: [], tests: [], lighthouse: [], build: {} };
const log = (...a) => console.log('›', ...a);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Navigateurs installés ----------
const chrome = chromeLauncher.Launcher.getInstallations()[0];
if (!chrome) throw new Error('Chrome est introuvable sur cet ordinateur.');
const edge = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => existsSync(p));

// ---------- Serveur de production ----------
if (!existsSync('dist/nahki/server/server.mjs')) throw new Error("Lancez d'abord : npm run build");
const serveur = spawn(process.execPath, ['dist/nahki/server/server.mjs'], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'ignore',
});
process.on('exit', () => serveur.kill());
for (let i = 0; i < 40; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {
    /* pas encore prêt */
  }
  await pause(250);
}
log('Serveur prêt sur', BASE);

// ---------- Données de démonstration (page Suivi uniquement) ----------
const base = JSON.parse(readFileSync('public/data/pictos.json', 'utf8'));
const parCat = (c) => base.filter((p) => p.categorie === c).map((p) => p.id);
const choix = [...parCat('manger').slice(0, 3), ...parCat('boire').slice(0, 2), ...parCat('besoins').slice(0, 2), ...parCat('emotions').slice(0, 2), ...parCat('actions').slice(0, 2), ...parCat('lieux').slice(0, 1)];
const touches = [23, 17, 9, 19, 6, 14, 8, 11, 4, 12, 7, 5];
const usageDemo = {
  depuis: Date.now() - 9 * 864e5,
  phrasesLues: 41,
  pictos: Object.fromEntries(choix.map((id, i) => [id, { touches: touches[i] ?? 3, dernier: Date.now() - i * 36e5 }])),
};
const favorisDemo = [[choix[0], choix[1]], [choix[3]], [choix[5], choix[7]]];

// ---------- Captures ----------
const VUES = { ordi: { width: 1280, height: 800 }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true }, tablette: { width: 820, height: 1180, isMobile: true, hasTouch: true } };

async function nouvellePage(navigateur, vue, { parent = false, demo = false, retarder = null } = {}) {
  const page = await navigateur.newPage();
  await page.setViewport({ ...VUES[vue], deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(
    (parent, demo, usage, favoris) => {
      if (parent) sessionStorage.setItem('nahki.parent', '1');
      if (demo) {
        localStorage.setItem('nahki.usage', JSON.stringify(usage));
        localStorage.setItem('nahki.favoris', JSON.stringify(favoris));
      }
    },
    parent, demo, usageDemo, favorisDemo,
  );
  if (retarder) {
    await page.setRequestInterception(true);
    page.on('request', (r) => (retarder.test(r.url()) ? setTimeout(() => r.continue().catch(() => {}), 6000) : r.continue().catch(() => {})));
  }
  return page;
}

async function aller(page, chemin, attente = 'networkidle0') {
  try {
    await page.goto(BASE + chemin, { waitUntil: attente, timeout: 20000 });
  } catch {
    /* une requête lente ne bloque pas la capture */
  }
  await pause(700);
}

async function capturer(page, nom, legende) {
  await page.screenshot({ path: join(CAPTURES, `${nom}.jpg`), type: 'jpeg', quality: 82 });
  resultats.captures.push({ nom, legende, url: page.url().replace(BASE, '') || '/' });
  log('capture', nom);
}

async function composerPhrase(page, n = 3) {
  const cases = await page.$$('.grille app-picto-card button.case');
  for (const c of cases.slice(0, n)) {
    await c.click();
    await pause(350);
  }
}

const nav = await puppeteer.launch({ executablePath: chrome.installPath ?? chrome, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });

const pages = [
  ['accueil', '/', 'Accueil'],
  ['bibliotheque', '/bibliotheque', 'Bibliothèque partagée'],
  ['connexion', '/connexion', 'Connexion'],
  ['inscription', '/inscription', 'Inscription'],
  ['aide', '/aide', 'Aide'],
  ['a-propos', '/a-propos', 'À propos'],
  ['confidentialite', '/confidentialite', 'Confidentialité'],
  ['contact', '/contact', 'Contact'],
  ['verrou', '/parent/verrou', 'Verrou parent'],
];
for (const [nom, chemin, legende] of pages) {
  const p = await nouvellePage(nav, 'ordi');
  await aller(p, chemin);
  if (nom === 'aide') await p.click('details summary').catch(() => {});
  await capturer(p, nom, legende);
  await p.close();
}

// Fiche picto : le premier picto publié de la bibliothèque
{
  const p = await nouvellePage(nav, 'ordi');
  await aller(p, '/bibliotheque');
  const lien = await p.$eval('a.carte__lien', (a) => a.getAttribute('href')).catch(() => null);
  if (lien) {
    await aller(p, lien);
    await capturer(p, 'fiche', 'Fiche picto');
  } else log('Aucun picto publié : pas de capture de la fiche');
  await p.close();
}

// Tableau : phrase composée, puis gardée en favori
{
  const p = await nouvellePage(nav, 'ordi');
  await aller(p, '/tableau');
  await capturer(p, 'tableau', 'Tableau de l’enfant');
  await composerPhrase(p, 3);
  await capturer(p, 'tableau-phrase', 'Phrase composée de trois pictos');
  await p.click('.outil--favori').catch(() => {});
  await pause(500);
  await capturer(p, 'tableau-favori', 'Phrase gardée : étoile pleine et « Mes phrases »');
  await p.close();
}

// Espace parent
for (const [nom, chemin, legende, demo] of [
  ['mes-pictos', '/parent/mes-pictos', 'Mes pictos', false],
  ['ajouter', '/parent/ajouter', 'Ajouter un picto', false],
  ['suivi', '/parent/suivi', 'Suivi d’utilisation (données de démonstration)', true],
  ['reglages', '/parent/reglages', 'Réglages', false],
  ['sauvegarde', '/parent/sauvegarde', 'Sauvegarde', false],
  ['imprimer', '/parent/imprimer', 'Imprimer', false],
]) {
  const p = await nouvellePage(nav, 'ordi', { parent: true, demo });
  await aller(p, chemin);
  await capturer(p, nom, legende);
  if (nom === 'reglages') {
    const tailles = await p.$$('label.taille');
    if (tailles[2]) await tailles[2].click();
    await p.click('.ligne-reglage .interrupteur input').catch(() => {});
    await pause(500);
    await capturer(p, 'reglages-grande', 'Grandes cases et mot arabe, aperçu en direct');
    await aller(p, '/tableau');
    await capturer(p, 'tableau-grand', 'Le tableau avec les réglages appliqués');
  }
  if (nom === 'imprimer') {
    await p.emulateMediaType('print');
    await pause(400);
    await capturer(p, 'imprimer-papier', 'Rendu à l’impression');
  }
  await p.close();
}

// États de chargement : réponses retardées pour voir les squelettes
for (const [nom, chemin, motif, legende] of [
  ['squelette-tableau', '/tableau', /pictos\.json/, 'Squelette du tableau'],
  ['squelette-bibliotheque', '/bibliotheque', /supabase/, 'Squelettes de la bibliothèque'],
]) {
  const p = await nouvellePage(nav, 'ordi', { retarder: motif });
  await aller(p, chemin, 'domcontentloaded');
  await pause(900);
  await capturer(p, nom, legende);
  await p.close();
}

// Formulaire : erreurs sous les champs
{
  const p = await nouvellePage(nav, 'ordi');
  await aller(p, '/contact');
  await p.click('form button[type=submit]').catch(() => {});
  await pause(400);
  await capturer(p, 'contact-erreurs', 'Erreurs signalées sous chaque champ');
  await p.close();
}

// Clavier : focus visible
{
  const p = await nouvellePage(nav, 'ordi');
  await aller(p, '/');
  for (let i = 0; i < 3; i++) await p.keyboard.press('Tab');
  await pause(300);
  await capturer(p, 'focus', 'Focus visible au clavier');
  await p.close();
}

// Mobile et tablette
for (const [nom, chemin, legende, opts] of [
  ['m-accueil', '/', 'Accueil', {}],
  ['m-tableau', '/tableau', 'Tableau', {}],
  ['m-bibliotheque', '/bibliotheque', 'Bibliothèque', {}],
  ['m-mes-pictos', '/parent/mes-pictos', 'Espace parent', { parent: true }],
  ['m-suivi', '/parent/suivi', 'Suivi', { parent: true, demo: true }],
]) {
  const p = await nouvellePage(nav, 'mobile', opts);
  await aller(p, chemin);
  if (nom === 'm-tableau') await composerPhrase(p, 2);
  await capturer(p, nom, legende);
  if (nom === 'm-accueil') {
    await p.click('.burger').catch(() => {});
    await pause(500);
    await capturer(p, 'm-menu', 'Menu burger ouvert');
  }
  await p.close();
}
{
  const p = await nouvellePage(nav, 'tablette');
  await aller(p, '/tableau');
  await capturer(p, 't-tableau', 'Tableau sur tablette');
  await p.close();
}
await nav.close();

// ---------- Tests multi-navigateurs ----------
const routes = ['/', '/tableau', '/bibliotheque', '/connexion', '/inscription', '/aide', '/a-propos', '/confidentialite', '/contact', '/parent/verrou', '/parent/mes-pictos', '/parent/ajouter', '/parent/suivi', '/parent/reglages', '/parent/sauvegarde', '/parent/imprimer'];
const largeurs = [390, 820, 1440];
for (const [nomNav, chemin] of [['Chrome', chrome.installPath ?? chrome], ...(edge ? [['Edge', edge]] : [])]) {
  const b = await puppeteer.launch({ executablePath: chemin, headless: true });
  for (const largeur of largeurs) {
    for (const route of routes) {
      const p = await b.newPage();
      await p.setViewport({ width: largeur, height: 900, isMobile: largeur < 800, hasTouch: largeur < 800 });
      await p.evaluateOnNewDocument(() => sessionStorage.setItem('nahki.parent', '1'));
      const erreurs = [];
      p.on('pageerror', (e) => erreurs.push(String(e.message).slice(0, 160)));
      p.on('console', (m) => m.type() === 'error' && erreurs.push(m.text().slice(0, 160)));
      let statut = 0;
      try {
        const r = await p.goto(BASE + route, { waitUntil: 'networkidle0', timeout: 20000 });
        statut = r?.status() ?? 0;
      } catch {
        /* délai dépassé : on vérifie quand même la page */
      }
      await pause(400);
      const verif = await p.evaluate(() => ({
        debordement: document.documentElement.scrollWidth - window.innerWidth,
        titre: !!document.querySelector('h1') || location.pathname === '/tableau',
        route: location.pathname,
      }));
      const ok = statut === 200 && verif.debordement <= 1 && verif.titre && verif.route === route;
      resultats.tests.push({ navigateur: nomNav, largeur, route, statut, ...verif, erreurs, ok });
      await p.close();
    }
    log(nomNav, largeur, 'px terminé');
  }
  await b.close();
}

// ---------- Lighthouse ----------
const lhChrome = await chromeLauncher.launch({ chromePath: chrome.installPath ?? chrome, chromeFlags: ['--headless=new'] });
for (const [nom, chemin] of [['accueil', '/'], ['tableau', '/tableau'], ['bibliotheque', '/bibliotheque'], ['aide', '/aide']]) {
  for (const appareil of ['mobile', 'ordinateur']) {
    const r = await lighthouse(
      BASE + chemin,
      { port: lhChrome.port, output: ['html', 'json'], logLevel: 'error' },
      appareil === 'ordinateur' ? desktopConfig : undefined,
    );
    const lhr = r.lhr;
    writeFileSync(join(LH, `${nom}-${appareil}.html`), r.report[0]);
    const a = lhr.audits;
    resultats.lighthouse.push({
      page: nom,
      appareil,
      erreur: lhr.runtimeError?.message,
      scores: Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round((c.score ?? 0) * 100)])),
      fcp: a['first-contentful-paint']?.displayValue,
      lcp: a['largest-contentful-paint']?.displayValue,
      tbt: a['total-blocking-time']?.displayValue,
      cls: a['cumulative-layout-shift']?.displayValue,
      poids: a['total-byte-weight']?.numericValue,
      aCorriger: Object.values(a)
        .filter((x) => x.score !== null && x.score < 0.9 && ['binary', 'numeric', 'metricSavings'].includes(x.scoreDisplayMode))
        .map((x) => `${x.id}: ${x.title}`)
        .slice(0, 15),
    });
    log('Lighthouse', nom, appareil, JSON.stringify(resultats.lighthouse.at(-1).scores));
  }
}
await lhChrome.kill();

// ---------- Poids du build ----------
const dossier = 'dist/nahki/browser';
const fichiers = readdirSync(dossier).filter((f) => /\.(js|css)$/.test(f));
const html = readFileSync(join(dossier, existsSync(join(dossier, 'index.csr.html')) ? 'index.csr.html' : 'index.html'), 'utf8');
const initiaux = new Set([...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1]));
resultats.build = {
  fichiers: fichiers.map((f) => {
    const contenu = readFileSync(join(dossier, f));
    return { f, octets: statSync(join(dossier, f)).size, gzip: gzipSync(contenu).length, initial: initiaux.has(f) };
  }),
};

writeFileSync(join(SORTIE, 'resultats.json'), JSON.stringify(resultats, null, 2));
const ok = resultats.tests.filter((t) => t.ok).length;
log(`Terminé : ${resultats.captures.length} captures, ${ok}/${resultats.tests.length} tests réussis, ${resultats.lighthouse.length} audits Lighthouse.`);
serveur.kill();
process.exit(0);
