# Recommandations & Checklist — Relate by Neo4j Hackathon

Synthèse des exigences explicites et des signaux implicites issus des guidelines officielles du hackathon (**Relate by Neo4j — "Context, Connected"** sur `relate.devpost.com`), de `relatedb/relate`, et du repo de **Michael Hunger (`@jexp`, VP Product Innovation chez Neo4j)** : [`github.com/jexp/relate-ideas`](https://github.com/jexp/relate-ideas).

---

## 1. Exigences explicites (Obligatoires pour la soumission)

- [ ] **Repo GitHub public** accessible sans authentification.
- [ ] **Topic GitHub exact `relate`** ajouté dans *About → ⚙️ → Topics* (obligatoire pour l'indexation par les organisateurs ; `relate-neo4j-hackathon` est également recommandé).
- [x] **Store Relate persistant dans le repo** : ne pas se limiter à une base `:memory:` éphémère ; les juges doivent pouvoir inspecter les vrais fichiers `.rl` commités (`cartridges/{038,007,008,038-4min}/scene.rl` et `fixtures/toy-or/scene.rl`).
- [x] **README clair et exécutable** : cas d'usage, comment Relate est utilisé, instructions d'installation/exécution simples, où vivent les données.
- [x] **Gestion propre des clés API** : tout doit tourner offline sans clé API pour évaluer la démo (`make demo`, `make check`, Web App WASM, MCP) ; indiquer clairement où fournir une clé uniquement si l'on veut recompiler une vidéo brute.
- [ ] **Soumission Devpost complète** avant la deadline : description claire du cas d'usage, lien GitHub public, et **vidéo de démo de 1 à 2 minutes**.

---

## 2. Recommandations techniques & patterns valorisés (explicites & implicites)

### A. Démontrer le « Why Graph? » (*Context, Connected*)
- **Ce que les juges cherchent :** prouver concrètement *pourquoi* une structure graphe résout un problème où un LLM brut, une base vectorielle (RAG) ou des tables SQL échouent.
- **Dans `video2relate` :**
  - Propagation causale multi-sauts strictement monotone dans le temps ($t_1 \le t_2$, `Q1`).
  - Négation temporelle (`Q3` : contact critique *sans* reset intermédiaire `REGLOVE`/`STERILIZE`/`DRAPE`).
  - Simulation contrefactuelle sans mutation de base (`Q4` What-If avec `$cut` et `$virtual_resets`).
  - Benchmark équitable 12Q mesuré (`Relate` 100% Task Accuracy ±15s, 0% hallucination, 4.45 ms p50 vs `Frame-RAG` 41.7% et `Video-LLM` 16.7%).

### B. Exploiter le moteur unifié de Relate (Graphe + Vecteur + Full-Text)
- **Conseil Neo4j :** ne pas écrire du glue code JS/Python pour recoller une recherche vectorielle et des traversées graphe — tout faire nativement en Cypher.
- **Dans `video2relate` :** `queries/q2_hybrid.cypher` combine `VECTOR INDEX` et `FULLTEXT INDEX` en WRRF ($k=60$) directement en Cypher 25 pur, portable entre CLI, Node et WASM.

### C. Architecture *Local-First* & *Agent-Native* (MCP)
- **Conseil Neo4j :** montrer que Relate tourne sans serveur lourd ni cloud (embarqué en CLI, Node, WASM navigateur) et s'intègre nativement avec des agents IA via **MCP** (`relate serve --mcp`).
- **Dans `video2relate` :**
  - Exécution 100% locale via `.rl` (Node/CLI) + WASM `:memory:` statique sur Vercel.
  - `.mcp.json` prêt à l'emploi en `--read-only` sur `or-038`, `or-007`, `or-008` + 4 prompts d'investigation documentés dans `docs/mcp.md`.

### D. Taxonomie / Schéma fixe avant extraction LLM (pattern `jexp/relate-ideas`)
- **Conseil implicite de `@jexp` :** définir un vocabulaire canonique d'entités et de relations avant de lancer un LLM/VLM d'extraction, plutôt que de laisser le modèle inventer des labels incohérents.
- **Dans `video2relate` :** registre fermé `registry/mmor-or.yaml` (17 entités, 4 zones), schémas Zod stricts, et boucle de **Self-Healing guidée par le graphe (P5)** qui détecte et répare les anomalies en Cypher (`:Correction`).

---

## 3. Signaux implicites de qualité qui font la différence chez les juges

- **Onboarding « Judges-First » (< 2 minutes) :** un juge qui clone le repo ou clique sur le lien live doit voir le produit fonctionner immédiatement sans configuration ni clé API.
  - *Action :* valider le test clean-room dans `/tmp` (`git clone` + `npm ci` + `make demo` sans `.env`).
- **Complétude > Scope géant :** un périmètre maîtrisé qui tourne de bout en bout sans bug score mieux qu'un prototype gigantesque à moitié cassé.
- **Visuels en haut du README :** screenshots / GIF de l'interface (Swimlane + Jumeau Spatial 2D + Query Lab) + lien vers la démo live et la vidéo dès les premières lignes du `README.md`. *(À ajouter plus tard.)*
- **Vidéo de démo 100% produit (1–2 min) :** éviter les slides ; montrer en direct l'app WASM, une requête Cypher, le What-If contrefactuel, et/ou un agent interrogeant le `.rl` via MCP.
- **Propreté Open Source :** fichier `LICENSE` à la racine (MIT ajouté), historique de commits lisible et atomique, transparence sur les outils IA utilisés et les licences des données (MM-OR).

---

## 4. Reste à faire avant soumission Devpost

1. Pousser `main` sur GitHub (avec le merge de `feat/polish-80-20`, `LICENSE` et ce document) et vérifier le déploiement Vercel (`https://video2relate.vercel.app`).
2. Vérifier sur GitHub que le repo est **public** et tagué avec le topic **`relate`**.
3. Ajouter 1–2 screenshots + le lien vidéo en haut du `README.md`.
4. Faire le test clean-room dans `/tmp` (`make demo` sans clé API).
5. Tourner la vidéo (90–110s) et soumettre sur `relate.devpost.com`.
