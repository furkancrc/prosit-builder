# Documentation technique

## Choisir son IA

Deux possibilités, à régler dans `.env` (ou dans les variables d'environnement de Coolify), puis redémarrer :

1. **Un service compatible OpenAI** : remplir `AI_BASE_URL`, `AI_MODEL` et, si le service en demande une, `AI_API_KEY`.

| Service | `AI_BASE_URL` |
|---|---|
| OpenAI | `https://api.openai.com/v1` |
| Mistral | `https://api.mistral.ai/v1` |
| OpenRouter (nombreux modèles) | `https://openrouter.ai/api/v1` |
| Ollama (en local, sans clé) | `http://localhost:11434/v1` (depuis Docker : l'adresse de la machine hôte, pas `localhost`) |

`AI_MODEL` est le nom du modèle tel que le service l'écrit. Pour un autre service, consulter sa documentation « compatible OpenAI ».

2. **Perplexity** : remplir seulement `PERPLEXITY_API_KEY`.

Avec un service compatible OpenAI, il n'y a **ni recherche web ni liste de sources** : l'IA s'appuie sur le prosit, les liens d'aide lus par le serveur et ses propres connaissances. La génération demande du JSON : si le service refuse une option, l'application réessaie sans elle. Un petit modèle peut tout de même répondre de travers.

## Mise en forme automatique

Le contenu généré par Perplexity (ou collé depuis ailleurs) est remis en forme par un **formateur déterministe** : `formatProsit` (`src/lib/format/`). C'est une fonction pure, sans réseau ni IA. La même entrée donne toujours la même sortie, et l'appliquer deux fois ne change plus rien. Il est appliqué :

- après chaque génération ou insertion de l'assistant, sur la rubrique concernée ;
- juste avant chaque export Word / PDF, ainsi que dans l'aperçu et la présentation (le document enregistré n'est pas modifié) ;
- à la demande, avec le bouton **« Mettre en forme »** de l'éditeur, annulable par Ctrl+Z.

Ce qu'il fait :

- **Texte** : retire le Markdown (`**`, `#`, backticks), les références `[1]` et les espaces en trop, et corrige les majuscules accentuées (« Etudier » → « Étudier »).
- **Plan d'action** : chaque élément devient un objet structuré (titre, description, points « libellé : texte », étapes numérotées, intérêt). L'ancien texte libre est découpé automatiquement : « - » donne un point, « 1. » une étape, « Avantage : » ou « → » l'intérêt. Les éléments vides qui doublonnent un élément rempli sont supprimés.
- **Hypothèses** : les symboles ✔ ◐ ✘ deviennent le statut, « hypothèse → justification » est séparé. Les doublons (similarité ≥ 0,8, accents et typos compris) sont fusionnés en gardant le statut et la justification la plus complète.
- **Restes d'import** : les paragraphes qui ne sont qu'un titre de rubrique (« Analyser le besoin. ») sont retirés.
- « terme : définition » n'est séparé que si le terme fait **6 mots au plus**. Une phrase longue qui contient « : » reste entière.

**Génération structurée** : le bouton « Rédiger » d'un élément (définition, justification d'hypothèse, élément du plan) appelle `/api/assistant/generate`.

- La route interroge Perplexity (`chat/completions`) avec `response_format: json_schema`, et la réponse est validée par zod (`src/lib/ai/structured.ts`).
- Si la réponse n'est pas un JSON conforme, le parseur déterministe prend le relais et un avertissement s'affiche. Aucun second appel à l'IA n'est fait.

**Export Word** :

- Aucun saut de ligne ni `<w:br/>` dans le texte.
- Le gras est réservé aux titres et aux libellés.
- Hypothèse : puce surlignée en gras, puis la justification en paragraphe retrait 720.
- Élément du plan : titre en puce, description retrait 720, points en vraies puces de niveau 1 avec libellé en gras, tableau éventuel, étapes en vraie numérotation décimale qui repart à 1 pour chaque élément, puis « **Intérêt :** ».
- Le PDF est produit à partir du même document.

## Générer le retour

Bouton **« Générer le retour »** sur l'onglet Retour. Sur la page Scenari du prosit : **Ctrl+A, Ctrl+C**, puis Ctrl+V dans la fenêtre. Perplexity part du prosit aller (mots clés, hypothèses, plan d'action) et le complète. Il écrit uniquement le contenu, en JSON validé ; la mise en page reste celle de l'export (style « Rapport (Times) » pour le rendu des prosits rendus en cours).

- **Collage de la page** (`src/lib/prosit-page.ts`) : le menu et les exercices sont retirés. On garde l'**énoncé** (sous « Sujet »), les **AAV** (sous « Objectifs d'apprentissage », recopiés tels quels avec leur importance « [n] », jamais envoyés à l'IA) et les **sources** (bloc « Ressources pour les étudiants »).
- **Sources en vrac** (`src/lib/sources.ts`, aussi dans l'assistant) : liens Markdown, URL nues avec leur libellé au-dessus, catégories Scenari, `?utm_…` retirés, doublons fusionnés (même page, même vidéo, faute de frappe dans un identifiant YouTube), « Chapitre 2 » rattaché à son lien, libellé trompeur signalé. Vidéos, pages privées et articles payants : seul le titre est utilisable.
- **Pipeline** (`src/lib/ai/gen/`), un appel par section : relecture orthographique des textes du groupe (refusée si la similarité de Levenshtein tombe sous 0,85) et extraction de l'entreprise, définitions des mots clés et mots inconnus du groupe (aucun terme ajouté), statut et justification des hypothèses, un appel par élément d'étude puis de réalisation (3 en parallèle), tests (Scénario | Action | Résultat attendu, puis vérifications). Recherche web limitée aux domaines des sources (`search_domain_filter`).
- **Plan d'action** : une réalisation explique comment faire, concrètement (console, menu) quand l'outil est connu, sinon la démarche. Les sous-parties prévues par le groupe (étapes déjà notées ou sous-éléments) sont toutes traitées puis fondues dans l'élément ; une sous-partie oubliée est remise telle quelle et signalée.
- **Prosits précédents** : les 3 derniers prosits retour de la même matière (`src/lib/ai/gen/history.ts`) sont résumés et donnés à l'IA, pour qu'elle reparte de l'infrastructure déjà en place (serveurs, domaine, groupes, partages) au lieu d'inventer des noms.
- **Linter** (`src/lib/ai/gen/lint.ts`) : 3 à 5 points (étude), libellé de 5 mots au plus, 3 à 10 étapes (réalisation), tableau de 2 à 5 colonnes et 8 lignes au plus sans ligne incomplète, aucune commande PowerShell / CMD, backtick, variable `$x`, invite `PS C:\>` ni chemin de registre, pas de markdown ni de symbole ✔ ◐ ✘. Les citations `[1]` sont retirées sans relance. En cas d'erreur : **une seule relance**, puis correction automatique et une ligne dans **« Points à vérifier »**.
- Un élément retouché à la main n'est jamais écrasé (empreinte `genHash`), sauf avec **Forcer**. Toute la génération s'annule en un seul Ctrl+Z.
- **Incidents de l'API** : un appel qui échoue pour une raison passagère (délai dépassé, limite de requêtes 429, erreur serveur, réponse coupée ou JSON illisible) est relancé 2 fois, avec une limite de réponse plus large ; un refus d'accès ou de crédit (400, 401, 402, 403) n'est pas relancé. Le flux de progression envoie un message de maintien de connexion toutes les 15 s, pour qu'un proxy ne coupe pas une génération longue, et la fenêtre dit clairement si la connexion s'est interrompue.
- **AAV** : l'importance « [n] » est gardée à l'export, et chaque acquis reçoit un statut coloré choisi par l'étudiant (vert acquis, orange partiel, rouge non acquis), comme les hypothèses. Les AAV n'ont pas de bouton ✦ : ils ne sont jamais rédigés ni modifiés par l'IA.

## Développement local

```bash
npm install
cp .env.example .env       # puis éditer les valeurs
npm run dev                # http://localhost:3000
npm test                   # tests unitaires (génération/import docx, noms de fichiers, listes)
npm run build
```

- Sans `APP_PASSWORD`, l'app est ouverte en développement et **bloquée en production**.
- L'export PDF a besoin de LibreOffice (`soffice`). Sous Windows, renseigne `SOFFICE_PATH=C:/Program Files/LibreOffice/program/soffice.exe`.

## Lancer avec Docker

```bash
cp .env.example .env       # définir APP_PASSWORD et SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
# → http://localhost:3000   (HOST_PORT=8080 docker compose up pour changer le port)
```

Les données (SQLite) sont stockées dans le volume `prosit-data`, monté sur `/data`.

Sauvegarde : `docker compose cp prosit-builder:/data/prosit.db ./prosit-backup.db`

## Variables d'environnement

| Variable | Obligatoire | Rôle |
|---|---|---|
| `APP_PASSWORD` | oui (prod) | Mot de passe unique de connexion |
| `SESSION_SECRET` | oui (prod) | Secret HMAC du cookie de session, 32 caractères aléatoires ou plus. Le changer déconnecte toutes les sessions |
| `DATA_DIR` | non | Dossier de la base SQLite (`/data` dans l'image) |
| `SOFFICE_PATH` | non | Chemin de LibreOffice s'il n'est pas dans le `PATH` |
| `PERPLEXITY_API_KEY` | non | Clé de l'API Perplexity pour l'assistant de rédaction |
| `PERPLEXITY_MODEL` | non | Modèle Perplexity (défaut `perplexity/sonar`), utilisé par l'assistant et par « Générer le retour » |
| `AI_BASE_URL` | non | Adresse d'un service compatible OpenAI ; prioritaire sur Perplexity |
| `AI_API_KEY` | non | Clé de ce service |
| `AI_MODEL` | oui avec `AI_BASE_URL` | Nom du modèle |
| `COOKIE_SECURE` | non | `false` pour accepter le cookie en HTTP simple (test sans HTTPS) |

## Déployer sur Coolify

1. **Pousser le dépôt** sur GitHub, GitLab ou Gitea (privé si tu préfères).
   ```bash
   git remote add origin git@github.com:<toi>/prosit-builder.git
   git push -u origin main
   ```
2. Dans Coolify : **Projects → ton projet → + New → Resource**, puis :
   - dépôt public : *Public Repository* et colle l'URL ;
   - dépôt privé : *Private Repository (with GitHub App)* ou *(with Deploy Key)*, en suivant l'assistant Coolify.
3. **Build Pack : `Dockerfile`** (et non Nixpacks). Branche : `main`. Base directory : `/`. Dockerfile location : `/Dockerfile`.
4. **Ports Exposes : `3000`**. Ne remplis pas « Ports Mappings », c'est le proxy Coolify (Traefik/Caddy) qui route le trafic.
5. **Persistent Storage** → *+ Add* → *Volume Mount* :
   - Name : `prosit-data`
   - Destination Path : `/data`

   Sans ce volume, la base est perdue à chaque redéploiement.
6. **Environment Variables** (onglet du service) :
   - `APP_PASSWORD` = ton mot de passe
   - `SESSION_SECRET` = résultat de `openssl rand -hex 32`
   - `DATA_DIR` = `/data`

   Ne coche pas « Build Variable » : ces variables ne servent qu'à l'exécution.
7. **Healthcheck** (onglet *Healthcheck*) : activé, Path `/api/health`, Port `3000`. L'image contient aussi un `HEALTHCHECK` Docker.
8. **Domaine et HTTPS** : dans *Domains*, saisis `https://prosit.ton-domaine.fr`. Crée d'abord chez ton registrar un enregistrement DNS **A** (ou CNAME) vers l'IP du serveur Coolify. Grâce au préfixe `https://`, Coolify obtient automatiquement un certificat Let's Encrypt.
9. **Deploy**. Le premier build prend quelques minutes, à cause de l'installation de LibreOffice. Ouvre ensuite le domaine, connecte-toi et règle tes valeurs par défaut dans **Réglages**.

Pour les mises à jour automatiques, active *Auto Deploy* (webhook) dans Coolify : chaque `git push` sur `main` redéploie.

> Alternative : Build Pack *Docker Compose* avec le `docker-compose.yml` fourni. Dans ce cas, retire la section `ports:` (Coolify n'en a pas besoin) et définis les mêmes variables.

### Checklist de déploiement

- [ ] Dépôt poussé, branche `main`
- [ ] Build Pack = Dockerfile, port exposé 3000
- [ ] Volume persistant monté sur `/data`
- [ ] `APP_PASSWORD`, `SESSION_SECRET` (aléatoire, 32+ caractères), `DATA_DIR=/data`
- [ ] Healthcheck `/api/health` au vert
- [ ] DNS A/CNAME vers le serveur, domaine en `https://…` dans Coolify
- [ ] Connexion OK, un export Word **et** un export PDF testés
- [ ] (Recommandé) sauvegarde planifiée du volume `/data`

## Structure

```
src/app/                 pages (liste, éditeur, réglages, login) et routes API
src/app/api/…            prosits, documents (+ export docx/pdf), import, settings, login, health
src/components/          Editor, ListEditor, Preview, MetaForm, DownloadDialog, SettingsForm…
src/lib/templates.ts     rubriques des prosits aller / retour (source unique pour formulaire, aperçu, docx, import)
src/lib/doc-model.ts     modèle intermédiaire partagé par l'aperçu et l'export
src/lib/format/          formateur déterministe formatProsit (texte, plan d'action, hypothèses)
src/lib/ai/              assistant Perplexity (discussion, génération structurée JSON)
src/lib/docx/            génération .docx (builder.ts) et import (import.ts)
src/lib/pdf.ts           conversion LibreOffice headless
src/lib/db.ts            SQLite (prosits, documents, réglages)
src/lib/filename.ts      gabarit de nom de fichier et nettoyage
tests/                   Vitest
```

### Gabarit de nom de fichier

Par défaut : `Prosit_{type}_{theme}_-_{numero}`, ce qui donne `Prosit_aller_SI_-_1.docx`.
Variables : `{type}` (aller/retour), `{Type}`, `{theme}` (partie avant « : »), `{themeComplet}`, `{numero}`, `{nom}`, `{date}`, `{auteur}`, `{groupe}`. (`{bloc}` reste accepté comme synonyme de `{themeComplet}`.) Les accents et les caractères interdits sont retirés.

### Prosit retour

Les rubriques du retour / CER sont définies dans `RETOUR_TEMPLATE` (`src/lib/templates.ts`) : les rubriques de l'aller, avec définitions, statuts et contenu riche, puis Synthèse, Questions du tuteur, AAV et Sources. Le formulaire, l'aperçu, l'export et l'import suivent automatiquement.

