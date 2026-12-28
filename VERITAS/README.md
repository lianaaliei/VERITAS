# 🔍 VERITAS

**Scientific Evidence Lab: see how published research on a claim really splits.**

Type a scientific claim, such as *"Vitamin D supplementation reduces depression"*. VERITAS pulls the latest studies live from public scholarly databases, sorts the evidence for and against, and shows how confident you can be. It never declares a claim true or false; it shows you the evidence so you can read it yourself.

[Features](#-features) · [How it works](#-how-it-works) · [Run it](#-run-it-locally) · [Deploy](#-deploy-for-free) · [Structure](#-project-structure)

---

## ✨ Features

- **Live evidence search.** Every search queries Europe PMC and OpenAlex in real time, with Crossref as a fallback when results are thin. No API keys needed.
- **Evidence verdict, not a verdict on truth.** An overall lean (supporting, contradicting, divided or insufficient) with a confidence level of Low, Moderate or High.
- **Seven result views:**
  - **Overview**: the split, the weighted balance and the confidence breakdown
  - **Evidence**: one card per study with stance, design, year, citations and the key sentence highlighted
  - **Evidence map**: a citation network between the studies found
  - **Timeline**: how the evidence has built up over the years
  - **Sources**: full reference list with DOI and database links
  - **Limitations**: automatic warnings about gaps and weaknesses in the evidence
  - **Method**: exactly how every score was calculated
- **Editable key terms.** Adjust the extracted search terms and re-run instantly.
- **Your judgement wins.** Override the stance of any study; the summary recalculates.
- **Export and print.** Download the full analysis as JSON or open a clean print view for reports.
- **Shareable links.** Each search and tab has its own URL.
- **Recent searches**, kept only in your browser.
- **Installable and offline-ready (PWA).** The app shell is cached; the last results are available offline.
- **Private.** No accounts, no tracking, no analytics, no cookies. Searches go straight from your browser to the databases.

---

## ⚙️ How it works

1. **Fetch.** Key terms are extracted from the claim and sent to Europe PMC and OpenAlex. Results are merged and de-duplicated by DOI and title. If fewer than 15 relevant studies remain, Crossref is queried too. Reference lists of the most-cited studies are fetched to build the evidence map.
2. **Sort.** Each study's title and abstract are scanned for supporting and contradicting cue phrases (e.g. *"significantly reduced"* vs *"no significant"*). Negated claims flip the stance.

   | Cues found | Stance |
   |---|---|
   | Supporting only | Supports |
   | Contradicting only | Contradicts |
   | Both | the side with at least twice as many, otherwise Mixed |
   | None | Unclear |

3. **Weigh.** Each study gets a weight:

   `weight = design × recency × citations`

   | Study design | Weight |
   |---|---|
   | Meta-analysis / systematic review | 5 |
   | Randomised controlled trial | 4 |
   | Review | 3 |
   | Cohort / case-control | 2.5 |
   | Research article | 2 |
   | Preprint | 1 |
   | Editorial / letter | 0.5 |

   Recency: ×1 for the last 5 years, ×0.85 for 5 to 10 years, ×0.7 for older. Citations add up to ×1.6 on a log scale.

   Confidence is scored from the total evidence weight, the number of strong studies (meta-analyses and RCTs) and the level of agreement.

> ⚠️ Stance detection is keyword-based and can misread nuance. Treat every result as a starting point for reading the studies themselves.

---

## 🚀 Run it locally

No build step and no dependencies.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` directly also works, but the offline features need the app to be served over HTTP.

---

## 🌐 Deploy for free

The app is fully static, so any static host works.

**GitHub Pages**
1. Create a public repository and upload all files in this folder.
2. Go to **Settings → Pages**, choose *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The site goes live at `https://<username>.github.io/<repo-name>/`.

**Netlify or Cloudflare Pages:** drag and drop the folder, no settings needed.

---

## 🗂 Project structure

```
index.html      layout: home, results, about
app.css         styles and responsive layout
app.js          search pipeline, scoring, charts, evidence map, export
logo.svg        logo
manifest.json   app manifest
sw.js           service worker (app shell cache-first, live data network-first)
```

**Tech stack:** HTML, CSS and vanilla JavaScript. No frameworks and no external libraries.

---

## 📚 Data sources

- [Europe PMC](https://europepmc.org): life-science literature, preprints and reference lists
- [OpenAlex](https://openalex.org): open index of scholarly works and citations
- [Crossref](https://www.crossref.org): DOI metadata

All data belongs to the respective databases and publishers. Please respect their terms of use.
