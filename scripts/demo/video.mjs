/**
 * Vidéo de démonstration de Nahki : front-end Angular <-> back-end Supabase <-> base PostgreSQL.
 *
 * Le script joue toute la démo seul dans Chrome, sur le vrai site (build de production)
 * et le vrai projet Supabase, et enregistre l'écran image par image. À côté du site, un
 * panneau montre en direct les appels au back-end et le contenu de la table pictos_partages.
 * Ensuite, scripts/demo/assembler.py en fait un MP4 avec la narration et les voix des pictos.
 *
 * Prérequis (une fois) :  npm run build
 *                         py -m pip install edge-tts      (narration et voix des pictos)
 * Lancement, depuis le dossier nahki :
 *                         node scripts/demo/video.mjs
 * Le script demande l'e-mail et le mot de passe d'un compte parent et d'un compte pro
 * (le mot de passe ne s'affiche pas et n'est écrit nulle part).
 * On peut aussi les donner par les variables DEMO_PARENT_EMAIL, DEMO_PARENT_MDP,
 * DEMO_PRO_EMAIL et DEMO_PRO_MDP.
 *
 * Sortie : scripts/demo/sortie/ (images, narration, timeline.json).
 * Attention : chaque lancement ajoute un picto « doudou » publié dans la bibliothèque.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import * as chromeLauncher from 'chrome-launcher';

async function portOccupe(port) {
  try {
    await fetch(`http://localhost:${port}`);
    return true;
  } catch {
    return false;
  }
}
let PORT = 4173;
while (await portOccupe(PORT)) PORT++; // un ancien serveur encore ouvert ne gêne pas
const BASE = `http://localhost:${PORT}`;
const DOSSIER = resolve('scripts/demo/sortie');
const IMAGES = join(DOSSIER, 'images');
const NARRATION = join(DOSSIER, 'narration');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('›', ...a);

// ---------- Supabase (clé publique du site, pour lire la table comme le site) ----------
const conf = readFileSync('src/app/core/config/supabase.config.ts', 'utf8');
const SUPA_URL = conf.match(/url\s*:\s*["']([^"']+)/)[1];
const SUPA_CLE = conf.match(/cle\s*:\s*["']([^"']+)/)[1];

// ---------- Comptes de démonstration ----------
function demander(question, cache = false) {
  process.stdout.write(question);
  return new Promise((res) => {
    const stdin = process.stdin;
    let s = '';
    if (cache && stdin.isTTY) stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const surDonnees = (bloc) => {
      for (const c of bloc) {
        if (c === '\r' || c === '\n') {
          stdin.removeListener('data', surDonnees);
          if (cache && stdin.isTTY) stdin.setRawMode(false);
          stdin.pause();
          if (cache) process.stdout.write('\n');
          return res(s.trim());
        }
        if (c === '\u0003') process.exit(1);
        if (c === '\u007f' || c === '\b') {
          s = s.slice(0, -1);
          continue;
        }
        s += c;
        if (cache && stdin.isTTY) process.stdout.write('*');
      }
    };
    stdin.on('data', surDonnees);
  });
}

const comptes = {
  parent: {
    email: process.env.DEMO_PARENT_EMAIL || (await demander('E-mail du compte PARENT : ')),
    mdp: process.env.DEMO_PARENT_MDP || (await demander('Mot de passe du compte PARENT : ', true)),
  },
  pro: {
    email: process.env.DEMO_PRO_EMAIL || (await demander('E-mail du compte PRO (orthophoniste) : ')),
    mdp: process.env.DEMO_PRO_MDP || (await demander('Mot de passe du compte PRO : ', true)),
  },
};

// ---------- Python + edge-tts : voix des pictos et narration ----------
const PY = ['py', 'python', 'python3'].find((c) => spawnSync(c, ['-c', 'import edge_tts'], { stdio: 'ignore' }).status === 0);
if (!PY) log("edge-tts introuvable : la vidéo n'aura pas de narration (installez-le avec : py -m pip install edge-tts).");

const nbVoix = existsSync('public/audio/pictos') ? readdirSync('public/audio/pictos').filter((f) => f.endsWith('.mp3')).length : 0;
if (PY && nbVoix < 44) {
  log('Génération des voix des pictos…');
  spawnSync(PY, ['scripts/voix/generer-voix.py'], { stdio: 'inherit' });
  log('Les voix sont dans public/ : relancez « npm run build » si elles ne sont pas jouées dans la vidéo.');
}

// ---------- Les textes de la démo ----------
const T = {
  intro: "Nahki est un tableau de communication qui parle en derja tunisienne, pour les enfants qui ne parlent pas encore. Le front-end est en Angular, le back-end sur Supabase.",
  accueil: "Depuis l'accueil, on ouvre le tableau de l'enfant. Aucun compte n'est nécessaire pour l'utiliser.",
  tableau: "L'enfant touche les images pour faire une phrase. Chaque mot est dit avec une voix tunisienne. Les pictos de base sont livrés avec le site, leurs images viennent de l'API ARASAAC.",
  verrou: "Le cadenas mène à l'espace parent. Il est protégé par une consigne écrite : un adulte la lit, un jeune enfant ne peut pas entrer.",
  ajouter: "Le parent ajoute la photo du doudou de son enfant, avec le mot en derja et en arabe. Ce picto reste sur l'appareil, dans IndexedDB : rien n'est envoyé au serveur.",
  connexion: "Pour partager ce picto avec les autres familles, le parent doit se connecter. C'est Supabase Auth qui vérifie l'e-mail et le mot de passe.",
  partage: "Le site envoie l'image au stockage Supabase, puis ajoute une ligne dans la base PostgreSQL, avec le statut « en attente ».",
  propositions: "Le parent suit sa proposition. Les règles d'accès de la base, les règles RLS, ne lui montrent que ses propres envois.",
  pro: "Une orthophoniste se connecte à son tour. Son rôle « pro » est lu dans la table des profils, et le site lui ouvre l'espace de validation.",
  valider: "Elle vérifie l'image et le mot, puis valide. Seul un compte pro a le droit de changer le statut : la base refuserait cette modification venant d'un parent.",
  bibliotheque: "Le picto est publié. Toutes les familles le voient dans la bibliothèque partagée, même sans compte, et peuvent l'ajouter à leur tableau.",
  fin: "En résumé : le tableau fonctionne sans serveur, et le back-end Supabase gère les comptes, le partage des pictos et leur validation.",
};

// Narration : un MP3 par texte (voix française), et sa durée lue dans les sous-titres.
mkdirSync(NARRATION, { recursive: true });
function narration(texte) {
  const nom = createHash('md5').update(texte).digest('hex').slice(0, 10);
  const mp3 = join(NARRATION, `${nom}.mp3`);
  const srt = join(NARRATION, `${nom}.srt`);
  const estimation = Math.max(3, texte.length / 14);
  if (!PY) return { fichier: null, duree: estimation };
  const vide = (p) => !existsSync(p) || statSync(p).size === 0; // un fichier vide = génération ratée
  if (vide(mp3) || vide(srt)) {
    spawnSync(PY, ['-m', 'edge_tts', '--voice', 'fr-FR-DeniseNeural', '--rate=+5%', '--text', texte, '--write-media', mp3, '--write-subtitles', srt], { stdio: 'ignore' });
  }
  if (vide(mp3)) return { fichier: null, duree: estimation };
  let duree = estimation;
  try {
    const temps = [...readFileSync(srt, 'utf8').matchAll(/(\d+):(\d+):(\d+)[,.](\d+)/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}`);
    if (temps.length) duree = Math.max(...temps);
  } catch {
    /* estimation */
  }
  return { fichier: `narration/${nom}.mp3`, duree };
}
log('Préparation de la narration…');
const N = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, narration(v)]));

// ---------- Serveur de production ----------
if (!existsSync('dist/nahki/server/server.mjs')) throw new Error("Lancez d'abord : npm run build");
const serveur = spawn(process.execPath, ['dist/nahki/server/server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
process.on('exit', () => serveur.kill());
let pret = false;
for (let i = 0; i < 120 && !pret; i++) {
  try {
    pret = (await fetch(BASE)).ok;
  } catch {
    /* pas encore prêt */
  }
  if (!pret) await pause(250);
}
if (!pret) throw new Error('Le serveur du site ne démarre pas. Relancez « npm run build » puis ce script.');
log('Serveur prêt sur', BASE);
if (existsSync('public/audio/pictos/nekol.mp3') && !existsSync('dist/nahki/browser/audio/pictos/nekol.mp3')) {
  log('Attention : les voix ne sont pas dans le build. Arrêtez (Ctrl+C), lancez « npm run build », puis relancez.');
}

// ---------- Chrome ----------
const chrome = chromeLauncher.Launcher.getInstallations()[0];
if (!chrome) throw new Error('Chrome est introuvable sur cet ordinateur.');
const nav = await puppeteer.launch({
  executablePath: chrome.installPath ?? chrome,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1920,1080', '--hide-scrollbars', '--mute-audio'],
});

// Photo du doudou (un emoji en grand sur un fond doux)
const photo = join(DOSSIER, 'doudou.png');
{
  const p = await nav.newPage();
  await p.setViewport({ width: 800, height: 800 });
  await p.setContent(
    `<body style="margin:0;width:800px;height:800px;display:grid;place-items:center;background:radial-gradient(circle at 40% 35%,#fff6e8,#f0d2ad)"><span style="font-size:500px;line-height:1;font-family:'Segoe UI Emoji','Noto Color Emoji',sans-serif">🧸</span></body>`,
  );
  await p.screenshot({ path: photo });
  await p.close();
}

const page = await nav.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });

// Le studio : le site dans un cadre, la légende dessous, le panneau back-end à droite.
// Il est chargé sur l'origine du site pour que le cadre soit pilotable directement.
await page.goto(`${BASE}/robots.txt`);
await page.setContent(readFileSync(new URL('./studio.html', import.meta.url), 'utf8'));

// Chaque son joué par le site est noté (pour le remettre dans la vidéo au bon moment).
await page.evaluateOnNewDocument(() => {
  const jouer = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) {
    try {
      console.log('__NAHKI_SON__' + JSON.stringify({ src: this.currentSrc || this.src, t: Date.now() }));
    } catch {
      /* rien */
    }
    return jouer.apply(this, a);
  };
});

page.on('dialog', (d) => d.accept().catch(() => {}));
const sons = [];
const narrations = [];
const journal = [];
const noter = (ligne) => journal.push(`${new Date().toISOString().slice(11, 19)}  ${ligne}`);
page.on('console', (m) => {
  const t = m.text();
  if (t.startsWith('__NAHKI_SON__')) sons.push(JSON.parse(t.slice(13)));
  else if (m.type() === 'error' || m.type() === 'warn') noter(`console.${m.type()} : ${t}`);
});
page.on('pageerror', (e) => noter(`erreur JS : ${e.message}`));
page.on('requestfailed', (r) => {
  noter(`requête échouée : ${r.method()} ${r.url()} -> ${r.failure()?.errorText}`);
  if (/supabase\.co/.test(r.url())) {
    studio.requete({ m: r.method(), svc: 'Supabase', chemin: new URL(r.url()).pathname.slice(0, 110), st: 'échec' }).catch(() => {});
  }
});

// ---------- Panneau : appels au back-end ----------
const studio = {
  legende: (etape, texte) => page.evaluate((e, t) => window.studio.legende(e, t), etape, texte),
  requete: (r) => page.evaluate((r) => window.studio.requete(r), r),
  base: (lignes, mot, connecte) => page.evaluate((l, m, c) => window.studio.base(l, m, c), lignes, mot, connecte),
  compte: (txt) => page.evaluate((t) => window.studio.compte(t), txt),
  curseur: (x, y) => page.evaluate((x, y) => window.studio.curseur(x, y), x, y),
  clic: () => page.evaluate(() => window.studio.clic()),
  titre: (visible, html) => page.evaluate((v, h) => window.studio.titre(v, h), visible, html ?? null),
};

page.on('response', (r) => {
  const req = r.request();
  const m = req.method();
  if (m === 'OPTIONS') return;
  let u;
  try {
    u = new URL(r.url());
  } catch {
    return;
  }
  let svc = null;
  if (u.host.endsWith('supabase.co')) {
    if (u.pathname.startsWith('/auth/')) svc = 'Supabase Auth';
    else if (u.pathname.startsWith('/storage/')) svc = 'Supabase Storage';
    else if (u.pathname.startsWith('/rest/')) svc = 'Base PostgreSQL';
    else svc = 'Supabase';
  } else if (u.host.endsWith('arasaac.org')) svc = 'API ARASAAC';
  if (!svc) return;
  let chemin = u.pathname;
  if (svc === 'Base PostgreSQL') chemin += u.search;
  try {
    chemin = decodeURIComponent(chemin);
  } catch {
    /* tel quel */
  }
  if (r.status() >= 400) noter(`réponse ${r.status()} : ${m} ${r.url()}`);
  studio.requete({ m, svc, chemin: chemin.slice(0, 110), st: r.status() }).catch(() => {});
});

// ---------- Enregistrement de l'écran ----------
rmSync(IMAGES, { recursive: true, force: true });
mkdirSync(IMAGES, { recursive: true });
const images = [];
const cdp = await page.createCDPSession();
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const f = `${String(images.length).padStart(6, '0')}.jpg`;
  writeFileSync(join(IMAGES, f), Buffer.from(data, 'base64'));
  images.push({ f, t: Math.round(metadata.timestamp * 1000) });
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

// ---------- Outils pour piloter le site ----------
await page.evaluate((url) => (document.querySelector('#site').src = url), `${BASE}/`);
await pause(500);
const site = page.frames().find((f) => f.name() === 'site');
if (!site) throw new Error('Cadre du site introuvable.');
await site.waitForSelector('h1', { timeout: 20000 });

const el = (sel, timeout = 20000) => site.waitForSelector(sel, { visible: true, timeout });

async function parTexte(sel, texte, timeout = 20000) {
  const h = await site.waitForFunction(
    (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t) && e.getClientRects().length),
    { timeout },
    sel,
    texte,
  );
  return h.asElement();
}

async function montrer(h) {
  await h.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await pause(200);
  const b = await h.boundingBox();
  if (b) {
    await studio.curseur(b.x + b.width / 2, b.y + b.height / 2);
    await pause(700);
  }
}

async function cliquer(h, attente = 600) {
  await montrer(h);
  await studio.clic();
  // Ce qui se trouve vraiment sous le curseur (diagnostic) ; puis clic direct sur l'élément
  const dessous = await h.evaluate((e) => {
    const r = e.getBoundingClientRect();
    const x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return x === e || e.contains(x) ? null : x ? `${x.tagName}.${x.className}` : 'rien';
  });
  if (dessous) noter(`clic : un autre élément est au-dessus du bouton (${dessous})`);
  await h.evaluate((e) => {
    e.focus?.();
    e.click();
  });
  await pause(attente);
}

// Tape un texte, puis vérifie qu'il est bien dans le champ : une page qui vient de se charger
// (rendu serveur puis hydratation d'Angular) peut remettre le formulaire à zéro.
async function taper(sel, texte, cache = false) {
  const valeur = () => site.$eval(sel, (e) => e.value).catch(() => null);
  for (let essai = 1; essai <= 3; essai++) {
    const h = await el(sel);
    await montrer(h);
    await studio.clic();
    // Un vrai clic de souris : il donne le clavier au cadre du site, puis au champ
    const b = await h.boundingBox();
    if (b) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await h.evaluate((e) => e.focus());
    await remplir(h, '');
    await h.type(texte, { delay: cache ? 25 : 80 });
    await pause(400);
    if ((await valeur()) === texte) return;
    noter(`champ ${sel} : saisie au clavier perdue (essai ${essai})`);
    await pause(800);
  }
  // Secours : on remplit le champ directement, comme le ferait le remplissage automatique du navigateur
  await remplir(await el(sel), texte);
  await pause(300);
  if ((await valeur()) !== texte) throw new Error(`Impossible de remplir le champ ${sel}`);
  noter(`champ ${sel} : rempli directement`);
}

// Donne une valeur au champ et prévient Angular (événement « input »)
function remplir(h, texte) {
  return h.evaluate((e, t) => {
    const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, t);
    e.dispatchEvent(new Event('input', { bubbles: true }));
  }, texte);
}

// Ouvre une page directement et laisse Angular finir de s'installer
async function ouvrir(chemin) {
  await site.goto(`${BASE}${chemin}`, { waitUntil: 'networkidle2' });
  await pause(1500);
}

const chemin = () => site.evaluate(() => location.pathname);
async function attendreChemin(test, timeout = 25000) {
  const fin = Date.now() + timeout;
  while (Date.now() < fin) {
    if (test(await chemin())) return;
    await pause(200);
  }
  throw new Error(`Page attendue non atteinte (page actuelle : ${await chemin()})`);
}

async function connecter(c, qui) {
  await el('input[type=email]');
  await pause(500);
  await taper('input[type=email]', c.email);
  await taper('input[type=password]', c.mdp, true);
  for (let essai = 1; essai <= 2; essai++) {
    await cliquer(await el('button[type=submit]'), 300);
    const issue = await site
      .waitForFunction(
        () => {
          if (!location.pathname.startsWith('/connexion')) return 'ok';
          const e = document.querySelector('.compte__erreur');
          return e && e.textContent.trim() ? e.textContent.trim() : false;
        },
        { timeout: 30000 },
      )
      .then((h) => h.jsonValue())
      .catch(() => 'pas de réponse de Supabase');
    if (issue === 'ok') break;
    noter(`connexion ${qui}, essai ${essai} : ${issue}`);
    if (/incorrect|confirmez/i.test(issue) || essai === 2) {
      throw new Error(`Connexion du compte ${qui} refusée : ${issue} Vérifiez l'e-mail et le mot de passe (et « Auto Confirm User » dans Supabase).`);
    }
    await pause(2000);
  }
  await pause(800);
}

async function nomConnecte(role) {
  const nom = await site.$eval('summary.compte__nom', (e) => e.textContent.trim()).catch(() => null);
  await studio.compte(nom ? `${nom} (${role})` : role);
}

async function deconnecter() {
  try {
    await cliquer(await el('summary.compte__nom', 8000), 400);
    await cliquer(await parTexte('.compte__menu button', 'Se déconnecter', 8000), 1500);
  } catch (e) {
    noter(`déconnexion par le menu impossible (${e.message}) : session effacée`);
  }
  // Dans tous les cas, plus aucune session ne doit rester
  const reste = await site.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')));
  if (reste) {
    await site.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith('-auth-token')).forEach((k) => localStorage.removeItem(k)));
    await ouvrir('/');
  }
  await studio.compte('personne (visiteur)');
}

// Une étape qui peut échouer sans arrêter la démo (simple mise en valeur)
async function facultatif(nom, action) {
  try {
    await action();
  } catch (e) {
    noter(`${nom} ignoré : ${e.message}`);
  }
}

// Une case du tableau par son mot ; à défaut, la première case de la catégorie
async function caseDuTableau(mot) {
  return (await site.$(`.grille button.case[aria-label="${mot}"]`)) ?? (await el('.grille button.case'));
}

// Lit la table avec les droits du compte connecté dans le site (mêmes règles RLS que le site).
async function lireBase(mot) {
  const jeton = await site.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
        try {
          return JSON.parse(localStorage.getItem(k)).access_token;
        } catch {
          /* suivant */
        }
      }
    }
    return null;
  });
  const entetes = { apikey: SUPA_CLE };
  if (jeton) entetes.Authorization = `Bearer ${jeton}`;
  try {
    const r = await fetch(`${SUPA_URL}/rest/v1/pictos_partages?select=id,mot,statut,cree_le&order=cree_le.desc&limit=5`, { headers: entetes });
    await studio.base(r.ok ? await r.json() : [], mot, !!jeton);
  } catch {
    /* panneau inchangé */
  }
}

async function scene(cle, etape, actions = async () => {}) {
  const n = N[cle];
  const debut = Date.now();
  await studio.legende(etape, T[cle]);
  if (n.fichier) narrations.push({ fichier: n.fichier, t: debut + 300 });
  try {
    await actions();
  } catch (e) {
    e.message = `étape « ${etape} » : ${e.message}`;
    throw e;
  }
  const reste = debut + 300 + n.duree * 1000 + 800 - Date.now();
  if (reste > 0) await pause(reste);
  log('Scène terminée :', etape);
}

// ---------- La démo ----------
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const debutVideo = Date.now();
await pause(300);

try {
  await scene('intro', 'Présentation', async () => {
    await pause(4500);
    await studio.titre(false);
  });

  await scene('accueil', 'Accueil', async () => {
    await pause(1500);
    const bouton = (await site.$('.hero a[href="/tableau"]')) ?? (await el('a[href="/tableau"]'));
    await cliquer(bouton, 300);
    await el('.grille button.case');
  });

  await scene('tableau', "Le tableau de l'enfant", async () => {
    await pause(800);
    await cliquer(await parTexte('button.onglet', 'Actions'), 900);
    await cliquer(await caseDuTableau('nheb'), 1500);
    await cliquer(await parTexte('button.onglet', 'Manger'), 900);
    await cliquer(await caseDuTableau('khobz'), 1500);
    await cliquer(await el('button.lire'), 3500);
  });

  await scene('verrou', 'Espace parent', async () => {
    await cliquer(await el('button.cadenas'), 400);
    const consigne = await (await el('.consigne')).evaluate((e) => e.textContent);
    await pause(1500);
    const forme = ['le rond', 'le triangle', 'le carré', "l'étoile"].find((n) => consigne.includes(n));
    if (forme) await cliquer(await el(`button.forme[aria-label="${forme}"]`), 600);
    for (let i = 0; i < 6 && !(await chemin()).startsWith('/parent/'); i++) {
      const c = await site.$eval('.consigne', (e) => e.textContent).catch(() => '');
      const f = ['le rond', 'le triangle', 'le carré', "l'étoile"].find((n) => c.includes(n));
      if (f) await cliquer(await el(`button.forme[aria-label="${f}"]`), 600);
    }
    await attendreChemin((p) => p.startsWith('/parent/'));
    await pause(1200);
  });

  await scene('ajouter', 'Ajouter un picto', async () => {
    await cliquer(await el('a[href="/parent/ajouter"]'), 600);
    for (let essai = 1; ; essai++) {
      const fichier = await site.waitForSelector('input[type=file]:not([capture])', { timeout: 20000 });
      await fichier.uploadFile(photo);
      const ok = await site.waitForSelector('img.photo__image', { visible: true, timeout: 10000 }).then(() => true, () => false);
      if (ok) break;
      noter(`photo non chargée (essai ${essai})`);
      if (essai >= 3) throw new Error("La photo du doudou n'a pas pu être ajoutée.");
    }
    await pause(1500);
    await taper('input[formcontrolname="mot"]', 'doudou');
    await taper('input[formcontrolname="motAr"]', 'دودو');
    await pause(800);
    await cliquer(await el('button[type=submit]'), 300);
    await attendreChemin((p) => p.startsWith('/parent/mes-pictos'));
    await pause(1000);
  });

  await scene('connexion', 'Connexion (Supabase Auth)', async () => {
    const ligne = await parTexte('li.ligne', 'doudou');
    await cliquer(await ligne.$('.ligne__actions button.btn--small:not(.btn--danger)'), 300);
    await attendreChemin((p) => p.startsWith('/connexion'));
    await pause(800);
    await connecter(comptes.parent, 'parent');
    await attendreChemin((p) => p.startsWith('/parent/mes-pictos'));
    await studio.compte('compte parent');
  });

  await scene('partage', 'Partage vers le back-end', async () => {
    for (let essai = 1; ; essai++) {
      const ligne = await parTexte('li.ligne', 'doudou');
      await cliquer(await ligne.$('.ligne__actions button.btn--small:not(.btn--danger)'), 300);
      const resultat = await site
        .waitForFunction(
          () => {
            const l = [...document.querySelectorAll('li.ligne')].find((e) => e.textContent.includes('doudou'));
            if (l?.textContent.includes('Envoyé')) return 'ok';
            const t = document.querySelector('.toast--erreur');
            return t ? 'erreur : ' + t.textContent.trim() : false;
          },
          { timeout: 60000 },
        )
        .then((h) => h.jsonValue())
        .catch(() => 'rien');
      const etat = await site.evaluate(() => ({
        bouton: [...document.querySelectorAll('li.ligne')].find((e) => e.textContent.includes('doudou'))?.querySelector('.ligne__actions')?.textContent.trim(),
        page: location.pathname,
        session: Object.keys(localStorage).some((k) => k.endsWith('-auth-token')),
      }));
      noter(`partage, essai ${essai} : ${resultat} ; ${JSON.stringify(etat)}`);
      if (resultat === 'ok') break;
      if (essai >= 2) throw new Error(`Le partage n'a pas abouti (${resultat}). Détails dans scripts/demo/sortie/journal.txt`);
      await pause(2000);
    }
    await pause(600);
    await lireBase('doudou');
  });

  await scene('propositions', 'Mes propositions', async () => {
    await ouvrir('/mes-propositions');
    await el('.liste .ligne');
    await nomConnecte('parent');
    await facultatif('mise en valeur de la proposition', async () => montrer(await parTexte('.liste .ligne', 'doudou', 8000)));
  });

  await scene('pro', 'Espace orthophoniste', async () => {
    await deconnecter();
    await ouvrir('/connexion');
    await connecter(comptes.pro, 'pro');
    if (!(await chemin()).startsWith('/pro')) {
      throw new Error(`Le compte ${comptes.pro.email} n'a pas le rôle « pro » (il arrive sur ${await chemin()}). Lancez la requête SQL qui le passe en pro.`);
    }
    await nomConnecte('orthophoniste');
    await el('article.fiche');
  });

  await scene('valider', 'Validation', async () => {
    const fiche = await parTexte('article.fiche', 'doudou');
    await montrer(fiche);
    await pause(1500);
    const avant = await site.$$eval('article.fiche', (l) => l.length);
    await cliquer(await fiche.$('button.btn--primary'), 300);
    const issue = await site
      .waitForFunction(
        (n) => {
          if (document.querySelectorAll('article.fiche').length < n) return 'ok';
          const t = document.querySelector('.toast--erreur');
          return t ? t.textContent.trim() : false;
        },
        { timeout: 30000 },
        avant,
      )
      .then((h) => h.jsonValue())
      .catch(() => 'pas de réponse');
    noter(`validation : ${issue}`);
    if (issue !== 'ok') throw new Error(`La validation n'a pas abouti : ${issue}`);
    await pause(1200);
    await lireBase('doudou');
  });

  await scene('bibliotheque', 'Bibliothèque partagée', async () => {
    await deconnecter();
    await ouvrir('/bibliotheque');
    await facultatif('recherche dans la bibliothèque', async () => {
      await taper('input[type=search]', 'doudou');
      const carte = await parTexte('article.carte', 'doudou', 15000);
      await carte.evaluate((e) => (e.style.outline = '4px solid #E8604C'));
      await montrer(carte);
    });
    await lireBase('doudou');
  });

  await scene('fin', 'Résumé', async () => {
    await pause(1500);
    await studio.titre(
      true,
      '<h1>Nahki <span class="ar">نحكي</span></h1><p>Front-end Angular · Back-end Supabase</p><p class="pile">Auth · Storage · PostgreSQL + RLS · API ARASAAC</p>',
    );
  });
  await pause(1500);
} catch (e) {
  console.error('\nLa démo s’est arrêtée :', e.message);
  await page.screenshot({ path: join(DOSSIER, 'erreur.png') });
  console.error('Capture de l’écran au moment de l’erreur : scripts/demo/sortie/erreur.png');
  process.exitCode = 1;
}

await cdp.send('Page.stopScreencast');
const fin = Date.now();
writeFileSync(join(DOSSIER, 'journal.txt'), journal.join('\n') + '\n');
writeFileSync(
  join(DOSSIER, 'timeline.json'),
  JSON.stringify({ debut: debutVideo, fin, base: BASE, images, narrations, sons }, null, 1),
);
await nav.close();
serveur.kill();
log(`Terminé : ${images.length} images, ${Math.round((fin - debutVideo) / 1000)} s, ${narrations.length} narrations, ${sons.length} sons.`);
if (!process.exitCode) log('Dernière étape : demandez à Claude d’assembler la vidéo (ou : python scripts/demo/assembler.py).');
process.exit(process.exitCode ?? 0);
