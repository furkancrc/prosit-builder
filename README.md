# Prosit Builder

[![Licence : MIT](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)

**Rédige tes prosits CESI sans te battre avec Word.**

Prosit Builder est une application web pour préparer les **prosits aller et retour**, puis les télécharger en **Word** ou en **PDF**, déjà mis en page.

## 💡 Pourquoi ce projet ?

À chaque boucle PBL, c'est la même chose : recopier la structure, aligner les puces, numéroter les rubriques, reporter l'aller dans le retour… et recommencer au prosit suivant.

L'idée est simple : **tu t'occupes du contenu, l'application s'occupe de la forme.**

## ✨ Ce que tu peux faire

- **Remplir ton prosit rubrique par rubrique**, avec un aperçu du document en direct.
- **Passer de l'aller au retour** sans rien recopier : le retour reprend ce que tu as déjà écrit.
- **Compléter le retour** avec des définitions, des statuts en couleur sur les hypothèses et les AAV, des images et des tableaux.
- **Coller la page du prosit** pour récupérer l'énoncé, les AAV et les sources.
- **Te faire aider par l'IA** (facultatif) pour rédiger ou corriger. Tu relis, tu gardes ce que tu veux, et tu peux tout annuler.
- **Choisir ta mise en page** parmi trois styles et exporter en `.docx` ou en PDF.
- **Présenter en groupe** avec une vue à projeter, mise à jour en direct.
- **Réviser** ton prosit retour avec des cartes.
- **Ranger tes prosits** par année et par matière.

La sauvegarde est automatique.

## 🚀 L'essayer chez toi

Il te faut [Node.js](https://nodejs.org/) (version 22 ou plus récente).

```bash
npm install
cp .env.example .env
npm run dev
```

Puis ouvre <http://localhost:3000>.

Avec Docker, après avoir choisi un mot de passe et un secret dans le fichier `.env` :

```bash
docker compose up -d --build
```

Deux choses sont facultatives en local :

- **l'export PDF** demande LibreOffice ;
- **l'assistant IA** fonctionne avec l'IA de ton choix ([comment la brancher](docs/TECHNIQUE.md#choisir-son-ia)).

## 🛠️ Sous le capot

| Pour | Technologie |
|---|---|
| L'application | Next.js, React, TypeScript |
| L'apparence | Tailwind CSS |
| Les données | SQLite |
| Les documents | `docx` et LibreOffice |
| L'assistant | Perplexity ou toute API compatible OpenAI |
| Les tests | Vitest |

Pour aller plus loin (fonctionnement détaillé, configuration, mise en ligne avec Coolify) : [documentation technique](docs/TECHNIQUE.md).

## 📄 Mentions et licence

Projet étudiant indépendant, **non affilié au CESI**. « CESI » est une marque de son propriétaire ; aucun logo officiel n'est utilisé. Les exemples présents dans le code et les tests sont fictifs.

Code distribué sous licence [MIT](LICENSE).

---

<p align="center">
  Fait avec ❤️ par <b>Furkan Ciraci</b><br>
  <a href="https://github.com/furkancrc">GitHub</a> · <a href="https://www.linkedin.com/in/furkan-ciraci/">LinkedIn</a>
</p>
