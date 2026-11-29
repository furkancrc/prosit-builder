# Prosit Builder

[![Licence : MIT](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)

Web app pour rédiger les **prosits aller / retour** du CESI et les exporter en **Word (.docx)** et en **PDF** au format « Boucle PBL » :
- en-tête « CESI _ÉCOLE D'INGÉNIEURS » souligné de jaune ;
- bandeau noir « PROSIT ALLER » et bloc jaune « Boucle PBL : <thème> » ;
- section Rôles, puis rubriques I à VIII (Mots clés, Contexte, Problématique, Contraintes, Livrables, Généralisation, Pistes de solution, Plan d'action), chacune avec un repère jaune ;
- puces ■ roses, et pied de page « PROSIT _ n ».

- Liste des prosits : créer, dupliquer, renommer, supprimer, importer un .docx existant.
- Onglets **Aller** et **Retour**. Le retour reprend les métadonnées de l'aller, et chacune peut être surchargée.
- Formulaire par rubrique avec des listes : glisser-déposer, sous-éléments, numérotation automatique et raccourcis clavier (Entrée, Tab, Maj+Tab, Alt+↑/↓, Retour arrière sur une ligne vide).
- Sauvegarde automatique avec indicateur « Enregistré », et aperçu du document en direct.
- **Prosit retour / CER** : une **fusion intelligente de l'aller**. À l'export, dans l'aperçu et dans la présentation, tout ce que l'aller contient et que le retour n'a pas encore est fusionné. Les textes et rôles vides sont repris, et les éléments de liste manquants sont insérés à leur place, sans doublon malgré les accents ou les reformulations. Ce qui est écrit dans le retour (définitions, statuts, images) prime toujours. Le bouton « Reprendre depuis l'aller » copie ces éléments dans le formulaire pour les compléter. Les sections propres au retour restées vides sont masquées. Le retour permet aussi :
  - une **définition / explication** sous chaque élément ; les mots clés sont exportés en tableau « Mot clé | Définition » ;
  - un **statut** sur les pistes de solution : ✔ validée / ◐ partielle / ✘ non validée, surligné en vert, orange ou rouge ;
  - les **AAV** (acquis d'apprentissage visés) sans couleur : le nombre entre crochets indique leur importance (« [3] Schématiser le SI… ») ;
  - du **contenu riche** sous chaque élément : paragraphes, **images et schémas** (envoi ou **Ctrl+V** d'une capture), grilles d'images légendées en 1 à 3 colonnes, **tableaux** ;
  - les sections **Synthèse**, **Questions du tuteur**, **AAV** et **Sources** ;
  - `**gras**` dans tous les textes.

  L'import d'un .docx de retour reprend les définitions (« mot : définition »), les surlignages, les images et les tableaux. Les images sont stockées dans `/data/assets`.
- **Trois mises en page au choix**, depuis le menu « Mise en page » de l'éditeur ou les Réglages. Le changement s'applique en direct à l'aperçu, et au Word / PDF téléchargés :
  - **Boucle PBL (CESI)** : en-tête CESI, bandeau noir, bloc titre jaune, rubriques I à XII, puces ■ roses ;
  - **Classique (Word)** : grand titre bleu « Prosit Aller n°2 », rubriques regroupées « I. Prendre connaissance… → 1) Mots clés, 2) Contexte », puces « - », Calibri, « Page X sur Y ».
  - **Rapport (Times)** : « *Boucle PBL 2 : thème* » en italique, « **Prosit retour :** » souligné, rubriques orange terminées par un point, sous-titres gras soulignés, puces « • », Times New Roman.
- **Import intelligent** : le type (aller / retour) est lu dans le fichier. Le contenu est **fusionné** et jamais écrasé : champs vides remplis, éléments existants complétés, nouveaux éléments insérés à leur place. Un aller vide est reconstitué à partir d'un retour importé.
- Navigation par rubriques : barre latérale avec l'état de chaque rubrique (remplie ou non), boutons précédent / suivant.
- **Aperçu synchronisé** : quand tu fais défiler l'aperçu, le formulaire défile avec lui, à la même rubrique et à la même avancée dans la rubrique (`src/lib/scroll-sync.ts`). Le sens inverse passe par la navigation par rubriques.
- **Aperçu en plein écran** : zoom à la molette avec **Ctrl + molette** (ou pincement du pavé tactile), centré sur le curseur ; **Ctrl +**, **Ctrl −** et **Ctrl 0** font la même chose au clavier. De 40 % à 300 %.
- **Annuler / Rétablir** (Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y), import et réinitialisation compris.
- **Mode Présentation** : une fenêtre à projeter, mise à jour en direct, qui surligne la rubrique en cours. Plein écran possible.
- **Raccourcis clavier** (aide avec F1) :
  - Alt+Maj+A Z E R T Y U I O P pour aller à une rubrique ;
  - Ctrl+Entrée pour la rubrique suivante, Ctrl+Maj+Entrée pour la précédente ;
  - Ctrl+S pour télécharger en Word, Ctrl+Alt+L pour changer de thème.
- Bouton thème clair/sombre dans l'en-tête, et lien vers le sujet du prosit (non exporté).
- Téléchargement Word ou PDF, avec un nom de fichier prérempli à partir d'un gabarit et modifiable.
- Réglages : auteur, classe, gabarit de nom, couleur d'accent, mode clair/sombre, police et couleur des titres du document.
- **Assistant de rédaction IA** (Perplexity), uniquement à la demande : bouton « Assistant » dans l'éditeur.
  - Il reçoit tout le prosit (et l'aller quand on est sur le retour), la rubrique en cours et le texte des **liens d'aide** enregistrés pour le prosit (cours, ressources données par l'école).
  - Actions rapides : proposer du contenu pour la rubrique, la corriger, relire tout le prosit ; ou question libre.
  - Le contenu proposé peut être ajouté à la rubrique, ou la remplacer, en un clic (Ctrl+Z pour annuler). Les sources web sont listées sous chaque réponse.
  - Les pages privées (Moodle connecté) et les PDF ne peuvent pas être lus par le serveur : coller le texte utile dans la discussion.
- Accès protégé par un mot de passe unique (`APP_PASSWORD`).

Stack : Next.js 15 (App Router) · TypeScript · Tailwind 4 · `docx` · LibreOffice headless · SQLite (`better-sqlite3`) · zod · Vitest.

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

## Mentions légales

Construit par **Furkan Ciraci** · [GitHub](https://github.com/furkancrc) · [LinkedIn](https://www.linkedin.com/in/furkan-ciraci/)

© 2026 Furkan Ciraci. Projet étudiant indépendant, **non affilié au CESI**. « CESI » est une marque de son propriétaire ; aucun logo officiel n'est utilisé. Les exemples présents dans le code et les tests sont fictifs.

## Licence

Distribué sous licence **MIT**, voir [LICENSE](LICENSE). Tu peux utiliser, modifier et redistribuer le code, à condition de conserver la mention de copyright.
