/* VERITAS — Scientific Evidence Lab. Vanilla JS, no dependencies. */
(function () {
  "use strict";

  /* ---------- helpers ---------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function stripTags(s) { return String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(); }
  function normTitle(t) { return String(t || "").toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
  function normDoi(d) { return d ? String(d).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim() : ""; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function median(a) { if (!a.length) return null; var b = a.slice().sort(function (x, y) { return x - y; }); var m = b.length >> 1; return b.length % 2 ? b[m] : Math.round((b[m - 1] + b[m]) / 2); }
  function fmt(n, d) { return Number(n).toFixed(d == null ? 1 : d); }
  var THIS_YEAR = new Date().getFullYear();

  var EXAMPLES = [
    "Vitamin D supplementation reduces depression",
    "Intermittent fasting improves insulin sensitivity",
    "Microplastics are found in human blood",
    "Coffee consumption increases risk of heart disease",
    "Blue light from screens disrupts sleep",
    "Exercise improves memory in older adults"
  ];
  var STOP = ("a an the and or of in on to for with by from as at is are was were be been being this that these those it its into than then " +
    "does do did not no can could may might will would should shall has have had which who whom what when where why how there their " +
    "our your his her they them we you i me my more most less much many some any all each every such very also only both either " +
    "increase increases increased increasing reduce reduces reduced reducing improve improves improved improving cause causes caused " +
    "lead leads affect affects effect effects risk found find finds associated association linked link between among people human humans " +
    "help helps make makes good bad better worse lower higher").split(" ");
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[w] = 1; });
  var KEEP_SHORT = { "d": 1, "b12": 1, "c": 1, "e": 1, "k": 1 };

  var SUPPORT_CUES = ["significantly increased", "significantly reduced", "significantly decreased", "significantly improved", "significantly higher", "significantly lower",
    "significant association", "significantly associated", "was associated with", "were associated with", "is associated with", "effective", "improved", "reduced risk",
    "positive correlation", "supports", "consistent with", "demonstrated", "detected in", "were found in", "was found in", "were detected", "was detected"];
  var CONTRA_CUES = ["no significant", "not significantly", "not associated", "did not", "no evidence", "failed to", "no effect", "not significant", "no difference",
    "contrary to", "does not support", "inconclusive", "no association", "not detected", "no clear", "insufficient evidence", "no benefit"];

  var DESIGNS = {
    meta: { label: "Meta-analysis / systematic review", short: "Meta-analysis", w: 5, strong: true },
    rct: { label: "Randomised controlled trial", short: "RCT", w: 4, strong: true },
    review: { label: "Review", short: "Review", w: 3 },
    obs: { label: "Cohort / case-control", short: "Cohort", w: 2.5 },
    article: { label: "Research article", short: "Article", w: 2 },
    preprint: { label: "Preprint", short: "Preprint", w: 1 },
    editorial: { label: "Editorial / letter", short: "Editorial", w: 0.5 }
  };
  var DESIGN_ORDER = ["meta", "rct", "review", "obs", "article", "preprint", "editorial"];
  var STANCES = ["Supports", "Contradicts", "Mixed", "Unclear"];
  var STANCE_COLOR = { Supports: "#3f7d58", Contradicts: "#b23a32", Mixed: "#b98a2e", Unclear: "#9a958a" };
  var TABS = [["overview", "Overview"], ["evidence", "Evidence"], ["map", "Evidence map"], ["timeline", "Timeline"], ["sources", "Sources"], ["limitations", "Limitations"], ["method", "Method"]];

  var S = {
    claim: "", terms: [], negated: false, raw: [], studies: [], edges: [], notes: [], fetchedAt: null,
    loading: false, error: null, tab: "overview", runId: 0,
    filters: { type: "all", yearFrom: "", minCites: "", sort: "weight" },
    map: { links: true, scale: 1, tx: 0, ty: 0 }
  };

  /* ---------- storage ---------- */
  function getRecent() { try { return JSON.parse(localStorage.getItem("veritas.recent") || "[]"); } catch (e) { return []; } }
  function addRecent(c) {
    try {
      var r = getRecent().filter(function (x) { return x.q.toLowerCase() !== c.toLowerCase(); });
      r.unshift({ q: c, t: Date.now() });
      localStorage.setItem("veritas.recent", JSON.stringify(r.slice(0, 8)));
    } catch (e) { /* storage unavailable */ }
  }

  /* ---------- claim analysis ---------- */
  function extractTerms(claim) {
    var words = claim.toLowerCase().replace(/[^a-z0-9\- ]+/g, " ").split(/\s+/);
    var out = [];
    words.forEach(function (w) {
      w = w.replace(/^-+|-+$/g, "");
      if (!w || STOPSET[w]) return;
      if (w.length < 3 && !KEEP_SHORT[w]) return;
      if (out.indexOf(w) < 0) out.push(w);
    });
    // "vitamin d" style: glue single letters to previous word
    var merged = [];
    out.forEach(function (w) {
      if (w.length === 1 && merged.length) merged[merged.length - 1] += " " + w; else merged.push(w);
    });
    return merged.slice(0, 6);
  }
  function isNegated(claim) {
    return /\b(not|no|never|cannot|can't|doesn't|don't|isn't|aren't|won't|without)\b/i.test(claim);
  }
  function stemRe(term) {
    // loose match: allow plural / suffix variants of the stem
    var t = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s-]+");
    var stem = term.length > 5 && term.indexOf(" ") < 0 ? t.replace(/(es|s|ing|ed|ion|al)$/, "") : t;
    return new RegExp("\\b" + stem + "[a-z]*", "i");
  }

  /* ---------- fetching ---------- */
  function getJSON(url, timeout) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeout || 20000) : null;
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }

  function fetchEPMC(q) {
    var url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=" + encodeURIComponent(q) +
      "&format=json&pageSize=40&resultType=core&sort=CITED%20desc";
    return getJSON(url).then(function (j) {
      var list = (j.resultList && j.resultList.result) || [];
      return list.map(function (r) {
        var types = (r.pubTypeList && r.pubTypeList.pubType) || [];
        if (typeof types === "string") types = [types];
        return {
          db: "Europe PMC", epmcId: r.id, epmcSource: r.source, doi: normDoi(r.doi), title: stripTags(r.title),
          authors: r.authorString || "", journal: (r.journalInfo && r.journalInfo.journal && r.journalInfo.journal.title) || r.bookOrReportDetails && r.bookOrReportDetails.publisher || "",
          year: parseInt(r.pubYear, 10) || null, abstract: stripTags(r.abstractText), types: types,
          cites: r.citedByCount || 0, oa: r.isOpenAccess === "Y", preprint: r.source === "PPR", refs: []
        };
      });
    });
  }

  function rebuildAbstract(inv) {
    if (!inv) return "";
    var arr = [];
    Object.keys(inv).forEach(function (w) { inv[w].forEach(function (i) { arr[i] = w; }); });
    return arr.join(" ").replace(/\s+/g, " ").trim();
  }
  function fetchOpenAlex(q, notes) {
    var url = "https://api.openalex.org/works?search=" + encodeURIComponent(q) +
      "&per_page=25&select=id,doi,title,publication_year,type,cited_by_count,primary_location,referenced_works,abstract_inverted_index";
    var map = function (j) {
      return (j.results || []).map(function (w) {
        var loc = w.primary_location || {}, src = loc.source || {};
        return {
          db: "OpenAlex", oaId: (w.id || "").replace("https://openalex.org/", ""), doi: normDoi(w.doi), title: stripTags(w.title),
          authors: "", journal: src.display_name || "", year: w.publication_year || null, abstract: rebuildAbstract(w.abstract_inverted_index),
          types: [w.type || ""], cites: w.cited_by_count || 0, oa: !!loc.is_oa, preprint: w.type === "preprint" || src.type === "repository",
          refs: (w.referenced_works || []).map(function (x) { return "oa:" + x.replace("https://openalex.org/", ""); }),
          url: loc.landing_page_url || ""
        };
      });
    };
    return getJSON(url).then(map).catch(function (e) {
      if (e.status === 429) {
        return sleep(1500).then(function () { return getJSON(url); }).then(map).catch(function () {
          notes.push("OpenAlex was busy (rate limit); its results were skipped this time.");
          return [];
        });
      }
      throw e;
    });
  }

  function fetchCrossref(q) {
    var url = "https://api.crossref.org/works?query=" + encodeURIComponent(q) + "&rows=20";
    return getJSON(url).then(function (j) {
      return ((j.message && j.message.items) || []).map(function (it) {
        var y = (it.issued && it.issued["date-parts"] && it.issued["date-parts"][0][0]) || null;
        return {
          db: "Crossref", doi: normDoi(it.DOI), title: stripTags((it.title || [""])[0]),
          authors: (it.author || []).slice(0, 4).map(function (a) { return (a.family || "") + (a.given ? " " + a.given.charAt(0) : ""); }).join(", "),
          journal: (it["container-title"] || [""])[0], year: y, abstract: stripTags(it.abstract), types: [it.type || ""],
          cites: it["is-referenced-by-count"] || 0, oa: false, preprint: it.type === "posted-content" || it.subtype === "preprint", refs: []
        };
      });
    });
  }

  function fetchRefs(st) {
    var url = "https://www.ebi.ac.uk/europepmc/webservices/rest/" + st.epmcSource + "/" + st.epmcId + "/references?format=json&pageSize=200";
    return getJSON(url, 15000).then(function (j) {
      var refs = (j.referenceList && j.referenceList.reference) || [];
      refs.forEach(function (r) {
        if (r.id && r.source) st.refs.push("ep:" + r.source + ":" + r.id);
        if (r.doi) st.refs.push("doi:" + normDoi(r.doi));
      });
    });
  }

  function dedupe(list) {
    var byDoi = {}, byTitle = {}, out = [];
    list.forEach(function (r) {
      if (!r.title || r.title.length < 8) return;
      var t = normTitle(r.title);
      var hit = (r.doi && byDoi[r.doi]) || byTitle[t];
      if (hit) {
        // merge fields from the later record
        ["epmcId", "epmcSource", "oaId", "doi", "authors", "journal", "year", "url"].forEach(function (k) { if (!hit[k] && r[k]) hit[k] = r[k]; });
        if ((r.abstract || "").length > (hit.abstract || "").length) hit.abstract = r.abstract;
        hit.cites = Math.max(hit.cites || 0, r.cites || 0);
        hit.oa = hit.oa || r.oa;
        hit.types = hit.types.concat(r.types);
        hit.refs = hit.refs.concat(r.refs);
        if (hit.dbs.indexOf(r.db) < 0) hit.dbs.push(r.db);
        if (r.doi) byDoi[r.doi] = hit;
        return;
      }
      r.dbs = [r.db];
      if (r.doi) byDoi[r.doi] = r;
      byTitle[t] = r;
      out.push(r);
    });
    return out;
  }

  /* ---------- scoring ---------- */
  function classify(st) {
    var ty = st.types.join(" ").toLowerCase(), ti = st.title.toLowerCase(), both = ty + " " + ti;
    if (/editorial|letter|comment|news|erratum|correction|paratext|retraction/.test(ty) || /^(editorial|comment|reply|response to|letter)\b/.test(ti)) return "editorial";
    if (st.preprint || /preprint|posted-content/.test(ty)) return "preprint";
    if (/meta-analys|meta analys|systematic review|systematic-review|umbrella review/.test(both)) return "meta";
    if (/randomi[sz]ed controlled|randomi[sz]ed clinical|randomi[sz]ed trial|randomi[sz]ed, |double-blind|placebo-controlled|\brct\b/.test(both)) return "rct";
    if (/\breview\b/.test(both)) return "review";
    if (/cohort|case-control|case control|cross-sectional|observational|prospective|longitudinal|mendelian randomi/.test(both)) return "obs";
    return "article";
  }

  function splitSentences(text) {
    var t = text.replace(/(\d)\.(\d)/g, "$1\u2024$2").replace(/\b(e\.g|i\.e|et al|vs|approx)\./gi, "$1\u2024");
    return (t.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).map(function (s) { return s.replace(/\u2024/g, ".").trim(); }).filter(Boolean);
  }
  function countCue(text, cue) {
    var re = new RegExp("\\b" + cue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g");
    var m = text.match(re); return m ? m.length : 0;
  }
  function analyzeStance(st, termRes) {
    var sents = splitSentences(st.title + ". " + (st.abstract || ""));
    var S1 = 0, C1 = 0, best = null, bestScore = 0;
    sents.forEach(function (s) {
      if (!termRes.some(function (re) { return re.test(s); })) return;
      var low = s.toLowerCase(), c = 0, sp = 0;
      CONTRA_CUES.forEach(function (cue) {
        var n = countCue(low, cue);
        if (n) { c += n; low = low.replace(new RegExp("\\b" + cue + "\\b", "g"), " ~ "); }
      });
      SUPPORT_CUES.forEach(function (cue) { sp += countCue(low, cue); });
      S1 += sp; C1 += c;
      if (sp + c > 0 && sp + c >= bestScore) { best = s; bestScore = sp + c; }
    });
    var stance = "Unclear";
    if (S1 > 0 && C1 === 0) stance = "Supports";
    else if (C1 > 0 && S1 === 0) stance = "Contradicts";
    else if (S1 > 0 && C1 > 0) stance = S1 >= 2 * C1 ? "Supports" : C1 >= 2 * S1 ? "Contradicts" : "Mixed";
    if (S.negated) stance = stance === "Supports" ? "Contradicts" : stance === "Contradicts" ? "Supports" : stance;
    if (!best) {
      best = sents.filter(function (s) { return termRes.some(function (re) { return re.test(s); }); }).pop() || "";
    }
    st.cueS = S1; st.cueC = C1;
    return { stance: stance, sentence: best };
  }

  function recency(y) { if (!y) return 0.7; var a = THIS_YEAR - y; return a <= 5 ? 1 : a <= 10 ? 0.85 : 0.7; }
  function citeFactor(c) { return Math.min(1.6, 1 + Math.log10(1 + (c || 0)) / 4); }

  function scoreAll() {
    var termRes = S.terms.map(stemRe);
    S.studies.forEach(function (st) {
      st.design = classify(st);
      var a = analyzeStance(st, termRes);
      st.auto = a.stance; st.sentence = a.sentence;
      st.weight = DESIGNS[st.design].w * recency(st.year) * citeFactor(st.cites);
    });
  }

  function stanceOf(st) { return st.override || st.auto; }

  function summarize() {
    var list = S.studies, Ws = 0, Wc = 0, counts = { Supports: 0, Contradicts: 0, Mixed: 0, Unclear: 0 }, strong = 0, years = [];
    list.forEach(function (st) {
      var s = stanceOf(st); counts[s]++;
      if (st.year) years.push(st.year);
      if (s === "Supports") Ws += st.weight;
      else if (s === "Contradicts") Wc += st.weight;
      else if (s === "Mixed") { Ws += st.weight / 2; Wc += st.weight / 2; }
      if (s !== "Unclear" && DESIGNS[st.design].strong) strong++;
    });
    var decided = counts.Supports + counts.Contradicts + counts.Mixed, Wt = Ws + Wc;
    var agree = Wt ? Math.max(Ws, Wc) / Wt : 0;
    var lean = "insufficient";
    if (decided >= 3 && Wt >= 5) lean = agree >= 0.65 ? (Ws >= Wc ? "supporting" : "contradicting") : "divided";
    var pW = Wt >= 25 ? 2 : Wt >= 10 ? 1 : 0, pD = strong >= 3 ? 2 : strong >= 1 ? 1 : 0, pA = agree >= 0.8 ? 2 : agree >= 0.65 ? 1 : 0;
    var pts = pW + pD + pA;
    var conf = lean === "insufficient" ? "Low" : pts >= 5 ? "High" : pts >= 3 ? "Moderate" : "Low";
    return { counts: counts, Ws: Ws, Wc: Wc, Wt: Wt, agree: agree, strong: strong, decided: decided, lean: lean, conf: conf,
      pts: pts, pW: pW, pD: pD, pA: pA, medianYear: median(years), total: list.length };
  }

  function limitations(sum) {
    var L = [], n = S.studies.length;
    var by = {}; S.studies.forEach(function (s) { by[s.design] = (by[s.design] || 0) + 1; });
    var old = S.studies.filter(function (s) { return s.year && THIS_YEAR - s.year > 10; }).length;
    var noAbs = S.studies.filter(function (s) { return !s.abstract; }).length;
    if (n < 10) L.push(["Few studies", "Only " + n + " relevant record" + (n === 1 ? "" : "s") + " matched the key terms. A small pool can swing on one paper."]);
    if (!by.meta && !by.rct) L.push(["No meta-analysis or RCT", "None of the matched studies is a randomised trial or a systematic synthesis, so causal claims rest on weaker designs."]);
    else if (!by.meta) L.push(["No meta-analysis", "No systematic review or meta-analysis was found to pool the individual studies."]);
    if (n && old / n > 0.5) L.push(["Mostly old evidence", Math.round(old / n * 100) + "% of the studies are more than 10 years old; newer work may differ."]);
    if (n && (by.preprint || 0) / n > 0.2) L.push(["Many preprints", by.preprint + " of " + n + " records are preprints that have not completed peer review."]);
    L.push(["Abstracts only", "Stance is read from titles and abstracts, not full texts." + (noAbs ? " " + noAbs + " record" + (noAbs === 1 ? " has" : "s have") + " no abstract at all." : "")]);
    L.push(["English-language databases", "Europe PMC, OpenAlex and Crossref skew towards English-language and indexed journals; regional and grey literature is under-represented."]);
    L.push(["Keyword-based stance can misread", "Cue phrases miss nuance, sarcasm, subgroup results and negations far from the cue. Check the highlighted sentence on each card and override where needed."]);
    if (sum.counts.Unclear / (n || 1) > 0.5) L.push(["Many unclear studies", sum.counts.Unclear + " studies had no clear stance cue near the key terms."]);
    if (S.negated) L.push(["Negated claim", "The claim contains a negation, so supporting and contradicting cues were swapped. Review stances carefully."]);
    S.notes.forEach(function (x) { L.push(["Data note", x]); });
    return L;
  }

  /* ---------- search pipeline ---------- */
  var STEP_LIST = ["Extracting key terms", "Querying Europe PMC", "Querying OpenAlex", "Merging and de-duplicating", "Checking Crossref if results are thin", "Fetching reference lists", "Scoring stance and weight"];
  function setStep(i, cls) {
    var li = $$("#steps li")[i]; if (!li) return;
    if (cls === "on") $$("#steps li").forEach(function (x) { x.classList.remove("on"); });
    li.className = cls;
  }
  function renderLoading() {
    $("#tabs").innerHTML = "";
    $("#fetched").textContent = "";
    $("#pane").innerHTML = '<div class="panel" aria-live="polite"><p class="label">Working</p><ol class="steps" id="steps">' +
      STEP_LIST.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>" +
      '<div class="kpis">' + "<div class='kpi'><div class='skel' style='height:44px'></div></div>".repeat(6) + "</div>" +
      '<div class="skel" style="height:26px;margin-bottom:16px"></div><div class="cols"><div><div class="skel" style="height:140px;margin-bottom:10px"></div><div class="skel" style="height:140px"></div></div>' +
      '<div><div class="skel" style="height:140px;margin-bottom:10px"></div><div class="skel" style="height:140px"></div></div></div></div>';
  }

  function runSearch(claim, terms) {
    var my = ++S.runId;
    S.claim = claim; S.negated = isNegated(claim);
    S.terms = terms && terms.length ? terms : extractTerms(claim);
    S.loading = true; S.error = null; S.notes = []; S.studies = []; S.edges = [];
    $("#r-claim").textContent = claim;
    renderTerms();
    renderLoading();
    setStep(0, "ok");
    if (!S.terms.length) { S.loading = false; S.error = "empty-terms"; renderResults(); return; }
    var q = S.terms.join(" ");
    setStep(1, "on");
    var ep = fetchEPMC(q).then(function (r) { if (my === S.runId) setStep(1, "ok"); return r; }, function (e) { if (my === S.runId) setStep(1, "warn"); throw e; });
    var oa = fetchOpenAlex(q, S.notes).then(function (r) { if (my === S.runId) setStep(2, "ok"); return r; }, function (e) { if (my === S.runId) setStep(2, "warn"); throw e; });
    setStep(2, "on");
    Promise.allSettled([ep, oa]).then(function (res) {
      if (my !== S.runId) return;
      if (res[0].status === "rejected") S.notes.push("Europe PMC could not be reached; its results are missing.");
      if (res[1].status === "rejected" && !S.notes.some(function (n) { return /OpenAlex/.test(n); })) S.notes.push("OpenAlex could not be reached; its results are missing.");
      setStep(3, "on");
      var all = dedupe([].concat(res[0].value || [], res[1].value || []));
      setStep(3, "ok");
      var rel = filterRelevant(all);
      setStep(4, "on");
      var more = rel.length < 15 ? fetchCrossref(q).then(function (cr) { return filterRelevant(dedupe(all.concat(cr))); }, function () {
        S.notes.push("Crossref fallback could not be reached."); return rel;
      }) : Promise.resolve(rel);
      return more.then(function (list) {
        if (my !== S.runId) return;
        setStep(4, "ok");
        S.studies = list;
        if (!list.length && res[0].status === "rejected" && res[1].status === "rejected") throw new Error("All databases failed to respond.");
        setStep(5, "on");
        var top = list.filter(function (s) { return s.epmcId; }).sort(function (a, b) { return b.cites - a.cites; }).slice(0, 10);
        return Promise.allSettled(top.map(fetchRefs)).then(function (r) {
          if (my !== S.runId) return;
          var fails = r.filter(function (x) { return x.status === "rejected"; }).length;
          if (fails) S.notes.push(fails + " reference list" + (fails > 1 ? "s" : "") + " could not be loaded; some citation links may be missing.");
          setStep(5, "ok"); setStep(6, "on");
          scoreAll(); buildEdges();
          S.studies.forEach(function (s, i) { s.idx = i; });
          S.fetchedAt = new Date(); S.loading = false;
          addRecent(claim);
          renderResults();
        });
      });
    }).catch(function (e) {
      if (my !== S.runId) return;
      S.loading = false; S.error = (e && e.message) || "Network error";
      renderResults();
    });
  }

  function filterRelevant(list) {
    var res = S.terms.map(stemRe), max = 3 * res.length;
    var need = Math.max(2, Math.ceil(0.4 * max));
    list.forEach(function (st) {
      var sc = 0;
      res.forEach(function (re) { if (re.test(st.title)) sc += 2; if (re.test(st.abstract || "")) sc += 1; });
      st.rel = sc;
    });
    return list.filter(function (s) { return s.rel >= need; }).sort(function (a, b) { return b.rel - a.rel || b.cites - a.cites; }).slice(0, 60);
  }

  function buildEdges() {
    var idx = {};
    S.studies.forEach(function (s, i) {
      if (s.doi) idx["doi:" + s.doi] = i;
      if (s.epmcId) idx["ep:" + s.epmcSource + ":" + s.epmcId] = i;
      if (s.oaId) idx["oa:" + s.oaId] = i;
    });
    var seen = {}; S.edges = [];
    S.studies.forEach(function (s, i) {
      s.refs.forEach(function (r) {
        var j = idx[r];
        if (j == null || j === i || seen[i + ">" + j]) return;
        seen[i + ">" + j] = 1; S.edges.push({ from: i, to: j });
      });
    });
  }

  /* ---------- routing ---------- */
  function parseHash() {
    var h = location.hash.replace(/^#\/?/, ""), qs = "", path = h;
    var k = h.indexOf("?"); if (k >= 0) { path = h.slice(0, k); qs = h.slice(k + 1); }
    var p = {}; qs.split("&").forEach(function (kv) { if (!kv) return; var a = kv.split("="); p[a[0]] = decodeURIComponent((a[1] || "").replace(/\+/g, " ")); });
    var parts = path.split("/");
    return { view: parts[0] || "home", tab: parts[1] || "overview", q: p.q || "", t: p.t ? p.t.split("|").filter(Boolean) : null };
  }
  function resultsHash(tab, claim, terms) {
    return "#/results/" + tab + "?q=" + encodeURIComponent(claim) + (terms ? "&t=" + encodeURIComponent(terms.join("|")) : "");
  }
  function showView(v) {
    ["home", "results", "about"].forEach(function (n) { $("#view-" + n).hidden = n !== v; });
    $$(".topnav a").forEach(function (a) { a.removeAttribute("aria-current"); });
  }
  function route() {
    var r = parseHash();
    closeDrawer();
    if (r.view === "about") { showView("about"); document.title = "About · VERITAS"; window.scrollTo(0, 0); return; }
    if (r.view === "results" && r.q) {
      showView("results");
      S.tab = TABS.some(function (t) { return t[0] === r.tab; }) ? r.tab : "overview";
      document.title = r.q + " · VERITAS";
      var tKey = r.t ? r.t.join("|") : extractTerms(r.q).join("|");
      if (r.q !== S.claim || tKey !== S.terms.join("|") || (!S.loading && !S.fetchedAt && !S.error)) runSearch(r.q, r.t);
      else if (!S.loading) renderResults();
      return;
    }
    showView("home"); document.title = "VERITAS — Scientific Evidence Lab";
    renderHome();
  }
  function go(claim) {
    claim = String(claim || "").trim();
    if (!claim) { claim = EXAMPLES[0]; $("#claim").value = claim; }
    var h = resultsHash("overview", claim);
    if (location.hash === h) { S.claim = ""; route(); } else location.hash = h;
  }

  /* ---------- home ---------- */
  function renderHome() {
    $("#examples").innerHTML = EXAMPLES.map(function (e) { return '<button class="chip" type="button" data-ex="' + esc(e) + '">' + esc(e) + "</button>"; }).join("");
    var rec = getRecent();
    $("#recent-wrap").hidden = !rec.length;
    $("#recent").innerHTML = rec.map(function (r) {
      return '<li><a href="' + esc(resultsHash("overview", r.q)) + '"><span>' + esc(r.q) + "</span><small>" + esc(new Date(r.t).toLocaleDateString()) + "</small></a></li>";
    }).join("");
  }

  /* ---------- terms ---------- */
  function renderTerms() {
    $("#terms").innerHTML = S.terms.map(function (t, i) {
      return '<span class="term">' + esc(t) + '<button type="button" data-rm="' + i + '" aria-label="Remove ' + esc(t) + '">×</button></span>';
    }).join("") + '<input id="term-add" type="text" placeholder="+ add term" aria-label="Add key term" maxlength="40" />';
  }
  function setTerms(terms) {
    location.hash = resultsHash(S.tab, S.claim, terms);
  }

  /* ---------- results shell ---------- */
  function renderTabs(sum) {
    var cnt = { overview: "", evidence: sum.total, map: S.edges.length ? S.edges.length + " links" : "", timeline: "", sources: "", limitations: limitations(sum).length, method: "" };
    $("#tabs").innerHTML = TABS.map(function (t) {
      return '<a href="' + esc(resultsHash(t[0], S.claim, S.terms)) + '"' + (t[0] === S.tab ? ' class="on" aria-current="page"' : "") + ">" +
        esc(t[1]) + (cnt[t[0]] !== "" ? "<small>" + esc(cnt[t[0]]) + "</small>" : "") + "</a>";
    }).join("");
    var on = $("#tabs a.on"); if (on && on.scrollIntoView && window.innerWidth < 720) on.scrollIntoView({ block: "nearest", inline: "center" });
  }

  function renderResults() {
    var pane = $("#pane");
    $("#r-claim").textContent = S.claim;
    if (S.loading) return;
    if (S.error) {
      $("#tabs").innerHTML = "";
      pane.innerHTML = S.error === "empty-terms"
        ? '<div class="state panel"><h2>No key terms left</h2><p>Add at least one key term above to search.</p></div>'
        : '<div class="state panel"><p class="label">Error</p><h2>The databases could not be reached</h2><p>' + esc(S.error) +
          ". Check your connection and try again; the sources are queried live.</p><button class=\"btn btn--accent\" type=\"button\" data-retry>Retry</button></div>";
      $("#fetched").textContent = "";
      return;
    }
    if (!S.studies.length) {
      $("#tabs").innerHTML = "";
      pane.innerHTML = '<div class="state panel"><p class="label">No evidence found</p><h2>No relevant studies matched</h2><p>Try removing a narrow key term above, using more common scientific wording, or rephrasing the claim.</p>' +
        (S.notes.length ? '<p class="notes">' + S.notes.map(esc).join("<br>") + "</p>" : "") +
        '<p><button class="btn" type="button" data-retry>Retry</button> <a class="btn" href="#/">New search</a></p></div>';
      $("#fetched").textContent = S.fetchedAt ? "Data fetched live · " + S.fetchedAt.toLocaleString() : "";
      return;
    }
    var sum = summarize();
    renderTabs(sum);
    var R = { overview: viewOverview, evidence: viewEvidence, map: viewMap, timeline: viewTimeline, sources: viewSources, limitations: viewLimitations, method: viewMethod };
    (R[S.tab] || viewOverview)(pane, sum);
    $("#fetched").textContent = "Data fetched live · " + S.fetchedAt.toLocaleString() + " · Europe PMC, OpenAlex" + (S.studies.some(function (s) { return s.dbs.indexOf("Crossref") >= 0; }) ? ", Crossref" : "");
  }

  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }

  function leanSentence(sum) {
    var L = { supporting: "Evidence leans <em>supporting</em>", contradicting: "Evidence leans <em>contradicting</em>", divided: "Evidence is <em>divided</em>", insufficient: "Evidence is <em>insufficient</em>" };
    return L[sum.lean];
  }

  function viewOverview(pane, sum) {
    var c = sum.counts, n = sum.total;
    var wS = sum.Ws, wC = sum.Wc, wM = 0, wU = 0;
    S.studies.forEach(function (s) { var t = stanceOf(s); if (t === "Mixed") wM += s.weight; if (t === "Unclear") wU += s.weight; });
    var tot = S.studies.reduce(function (a, s) { return a + s.weight; }, 0) || 1;
    var ws = 0, wc = 0; S.studies.forEach(function (s) { var t = stanceOf(s); if (t === "Supports") ws += s.weight; if (t === "Contradicts") wc += s.weight; });
    pane.innerHTML =
      (S.notes.length ? '<p class="notes">' + S.notes.map(esc).join("<br>") + "</p>" : "") +
      '<div class="kpis">' +
      '<div class="kpi"><b>' + n + "</b><span>Studies</span></div>" +
      '<div class="kpi s"><b>' + c.Supports + "</b><span>Supporting</span></div>" +
      '<div class="kpi c"><b>' + c.Contradicts + "</b><span>Contradicting</span></div>" +
      '<div class="kpi u"><b>' + (c.Unclear + c.Mixed) + "</b><span>Unclear / mixed</span></div>" +
      '<div class="kpi"><b>' + (sum.medianYear || "—") + "</b><span>Median year</span></div>" +
      '<div class="kpi conf"><b>' + sum.conf + "</b><span>Confidence</span></div></div>" +
      '<div class="panel"><p class="label">Where the evidence leans</p><p class="lean">' + leanSentence(sum) + ".</p>" +
      '<p class="muted" style="margin:0 0 6px">Share of total evidence weight (' + fmt(tot) + "), not a verdict on whether the claim is true.</p>" +
      '<div class="split" role="img" aria-label="Weighted split: ' + pct(ws, tot) + "% supporting, " + pct(wc, tot) + "% contradicting, " + pct(wM, tot) + "% mixed, " + pct(wU, tot) + '% unclear">' +
      '<div class="s" style="width:' + (ws / tot * 100) + '%"></div><div class="m" style="width:' + (wM / tot * 100) + '%"></div>' +
      '<div class="c" style="width:' + (wc / tot * 100) + '%"></div><div class="u" style="width:' + (wU / tot * 100) + '%"></div></div>' +
      '<div class="legend"><span><i style="background:var(--support)"></i>Supporting ' + pct(ws, tot) + "%</span><span><i style=\"background:var(--mixed)\"></i>Mixed " + pct(wM, tot) +
      '%</span><span><i style="background:var(--contra)"></i>Contradicting ' + pct(wc, tot) + '%</span><span><i style="background:var(--unclear)"></i>Unclear ' + pct(wU, tot) + "%</span></div>" +
      '<div class="factors">' +
      '<div class="factor"><b>' + fmt(sum.Wt) + "</b>Weight of studies with a stance · " + sum.pW + "/2 pts</div>" +
      '<div class="factor"><b>' + sum.strong + "</b>Meta-analyses and RCTs with a stance · " + sum.pD + "/2 pts</div>" +
      '<div class="factor"><b>' + pct(sum.agree, 1) + "%</b>Agreement between sides · " + sum.pA + "/2 pts</div></div>" +
      '<p class="muted" style="margin:14px 0 0;font-size:13px">Confidence <b>' + sum.conf + "</b> from " + sum.pts + "/6 points" +
      (sum.lean === "insufficient" ? " (capped at Low because the evidence is insufficient)" : "") + '. See <a href="' + esc(resultsHash("method", S.claim, S.terms)) + '">Method</a>.</p></div>' +
      '<div class="panel"><p class="label">Heaviest studies</p>' + S.studies.slice().sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3).map(card).join("") + "</div>";
  }

  /* ---------- evidence ---------- */
  var hlCache = { key: "", re: null };
  function highlight(sentence) {
    var key = S.terms.join("|");
    if (hlCache.key !== key) {
      var cues = CONTRA_CUES.concat(SUPPORT_CUES).sort(function (a, b) { return b.length - a.length; }).map(function (c) { return "\\b" + c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b"; });
      var terms = S.terms.map(function (t) { return stemRe(t).source; });
      hlCache = { key: key, re: new RegExp("(" + cues.concat(terms).join("|") + ")", "gi") };
    }
    var out = "", last = 0, s = String(sentence || "");
    s.replace(hlCache.re, function (m, g, off) {
      var low = m.toLowerCase();
      var cls = CONTRA_CUES.indexOf(low) >= 0 ? "c" : SUPPORT_CUES.indexOf(low) >= 0 ? "s" : "t";
      out += esc(s.slice(last, off)) + '<mark class="' + cls + '">' + esc(m) + "</mark>";
      last = off + m.length; return m;
    });
    return out + esc(s.slice(last));
  }
  function studyLink(st) {
    if (st.doi) return "https://doi.org/" + st.doi;
    if (st.epmcId) return "https://europepmc.org/article/" + st.epmcSource + "/" + st.epmcId;
    return st.url || "";
  }
  function card(st) {
    var d = DESIGNS[st.design], s = stanceOf(st), link = studyLink(st);
    var title = esc(st.title);
    return '<article class="card st-' + s + '">' +
      (link ? '<a class="card__title" href="' + esc(link) + '" target="_blank" rel="noopener">' + title + "</a>" : '<p class="card__title">' + title + "</p>") +
      '<div class="card__meta"><span class="badge' + (d.strong ? " strong" : "") + '">' + esc(d.short) + "</span>" +
      (st.preprint ? '<span class="badge pp">Preprint</span>' : "") + (st.oa ? '<span class="badge oa">Open access</span>' : "") +
      "<span>" + esc(st.journal || "Unknown venue") + "</span><span class=\"mono\">" + (st.year || "n.d.") + '</span><span class="mono">' + st.cites + " cit.</span></div>" +
      (st.sentence ? '<p class="quote">' + highlight(st.sentence) + "</p>" : '<p class="quote muted">No sentence with the key terms was found in the abstract.</p>') +
      '<div class="card__foot"><button class="linkbtn" type="button" data-study="' + st.idx + '">Weight ' + fmt(st.weight, 2) + " · details</button>" +
      '<label class="override"><span class="sr">Stance for this study</span><select data-ov="' + st.idx + '">' +
      '<option value="">Auto: ' + st.auto + "</option>" + STANCES.map(function (x) { return '<option value="' + x + '"' + (st.override === x ? " selected" : "") + ">" + x + "</option>"; }).join("") +
      "</select></label></div></article>";
  }

  function filtered() {
    var f = S.filters, yf = parseInt(f.yearFrom, 10), mc = parseInt(f.minCites, 10);
    var list = S.studies.filter(function (s) {
      if (f.type !== "all" && s.design !== f.type) return false;
      if (yf && (!s.year || s.year < yf)) return false;
      if (mc && s.cites < mc) return false;
      return true;
    });
    var k = f.sort;
    list.sort(function (a, b) {
      return k === "year" ? (b.year || 0) - (a.year || 0) : k === "cites" ? b.cites - a.cites : k === "relevance" ? b.rel - a.rel : b.weight - a.weight;
    });
    return list;
  }
  function viewEvidence(pane) {
    var present = DESIGN_ORDER.filter(function (k) { return S.studies.some(function (s) { return s.design === k; }); });
    var f = S.filters;
    pane.innerHTML = '<div class="filters">' +
      '<label>Type<select id="f-type"><option value="all">All types</option>' + present.map(function (k) { return '<option value="' + k + '"' + (f.type === k ? " selected" : "") + ">" + esc(DESIGNS[k].label) + "</option>"; }).join("") + "</select></label>" +
      '<label>From year<input id="f-year" type="number" inputmode="numeric" min="1900" max="' + THIS_YEAR + '" value="' + esc(f.yearFrom) + '" placeholder="Any" /></label>' +
      '<label>Min citations<input id="f-cites" type="number" inputmode="numeric" min="0" value="' + esc(f.minCites) + '" placeholder="0" /></label>' +
      '<label>Sort<select id="f-sort">' + [["weight", "Weight"], ["year", "Newest"], ["cites", "Most cited"], ["relevance", "Relevance"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (f.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label></div>" +
      '<div id="ev-lists"></div>';
    renderLists();
  }
  function renderLists() {
    var box = $("#ev-lists"); if (!box) return;
    var list = filtered();
    var by = function (st) { return list.filter(function (s) { return stanceOf(s) === st; }); };
    var sp = by("Supports"), co = by("Contradicts"), rest = by("Mixed").concat(by("Unclear"));
    var col = function (cls, name, arr) {
      return '<div class="col ' + cls + '"><h3>' + name + "<small>" + arr.length + " · weight " + fmt(arr.reduce(function (a, s) { return a + s.weight; }, 0)) + "</small></h3>" +
        (arr.length ? arr.map(card).join("") : '<p class="muted">None with the current filters.</p>') + "</div>";
    };
    box.innerHTML = '<div class="cols">' + col("s", "Supporting", sp) + col("c", "Contradicting", co) + "</div>" +
      '<details class="more"' + (S.openMore ? " open" : "") + '><summary>Mixed and unclear <span class="mono muted" style="font-size:13px">(' + rest.length + ")</span></summary>" +
      '<div class="grid2">' + (rest.length ? rest.map(card).join("") : '<p class="muted">None.</p>') + "</div></details>";
    var dt = $("details.more", box); if (dt) dt.addEventListener("toggle", function () { S.openMore = dt.open; });
  }

  /* ---------- details drawer ---------- */
  function openDrawer(i) {
    var st = S.studies[i]; if (!st) return;
    var d = DESIGNS[st.design], link = studyLink(st);
    var cites = S.edges.filter(function (e) { return e.from === i; }).map(function (e) { return S.studies[e.to]; });
    var citedBy = S.edges.filter(function (e) { return e.to === i; }).map(function (e) { return S.studies[e.from]; });
    var rel = function (arr) { return arr.map(function (s) { return '<li><button class="linkbtn" style="text-align:left" type="button" data-study="' + s.idx + '">' + esc(s.title) + "</button></li>"; }).join(""); };
    $("#drawer-body").innerHTML = '<p class="label">Study · ' + esc(stanceOf(st)) + (st.override ? " (your override)" : "") + "</p>" +
      '<h2 id="drawer-title" style="font-size:20px">' + esc(st.title) + "</h2>" +
      '<p class="muted" style="font-size:13px">' + esc(st.authors || "") + (st.authors ? "<br>" : "") + esc(st.journal || "") + " · " + (st.year || "n.d.") + " · " + st.cites + " citations · via " + esc(st.dbs.join(", ")) + "</p>" +
      (st.sentence ? '<p class="quote">' + highlight(st.sentence) + "</p>" : "") +
      '<table><tr><th>Design</th><td>' + esc(d.label) + '</td><td class="n">' + d.w + "</td></tr><tr><th>Recency</th><td>" + (st.year ? THIS_YEAR - st.year + " yrs old" : "Unknown") + '</td><td class="n">× ' + recency(st.year) +
      '</td></tr><tr><th>Citations</th><td>' + st.cites + '</td><td class="n">× ' + fmt(citeFactor(st.cites), 2) + '</td></tr><tr><th>Weight</th><td></td><td class="n"><b>' + fmt(st.weight, 2) + "</b></td></tr></table>" +
      (st.abstract ? '<p class="label" style="margin-top:14px">Abstract</p><p style="font-size:13px;color:var(--ink-2)">' + esc(st.abstract.length > 900 ? st.abstract.slice(0, 900) + "…" : st.abstract) + "</p>" : "") +
      (cites.length ? '<p class="label">Cites in these results</p><ul class="plain" style="font-size:13px">' + rel(cites) + "</ul>" : "") +
      (citedBy.length ? '<p class="label">Cited by in these results</p><ul class="plain" style="font-size:13px">' + rel(citedBy) + "</ul>" : "") +
      (link ? '<p><a class="btn" href="' + esc(link) + '" target="_blank" rel="noopener">Open source record</a></p>' : "");
    $("#drawer").hidden = false;
    $("#drawer-close").focus();
  }
  function closeDrawer() { var d = $("#drawer"); if (d) d.hidden = true; }

  /* ---------- evidence map (SVG tree) ---------- */
  function trunc(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function viewMap(pane) {
    var groups = DESIGN_ORDER.map(function (k) {
      return { k: k, items: S.studies.filter(function (s) { return s.design === k; }).sort(function (a, b) { return b.weight - a.weight; }) };
    }).filter(function (g) { return g.items.length; });
    var row = 26, gap = 14, y = 40, W = 940, xR = 90, xB = 330, xL = 560;
    var pos = {};
    groups.forEach(function (g) {
      var y0 = y;
      g.items.forEach(function (s) { pos[s.idx] = y; y += row; });
      g.y = (y0 + y - row) / 2; y += gap;
    });
    var H = Math.max(420, y + 20), rootY = H / 2;
    var curve = function (x1, y1, x2, y2) { var mx = (x1 + x2) / 2; return "M" + x1 + "," + y1 + " C" + mx + "," + y1 + " " + mx + "," + y2 + " " + x2 + "," + y2; };
    var svg = "";
    groups.forEach(function (g) {
      svg += '<path d="' + curve(xR + 60, rootY, xB - 8, g.y) + '" fill="none" stroke="#cfc8b8" stroke-width="2"/>';
      g.items.forEach(function (s) { svg += '<path d="' + curve(xB + 8, g.y, xL - 8, pos[s.idx]) + '" fill="none" stroke="#e4dfd3" stroke-width="1.2"/>'; });
    });
    var links = "";
    S.edges.forEach(function (e) {
      var y1 = pos[e.from], y2 = pos[e.to], bend = Math.min(200, 24 + Math.abs(y1 - y2) * 0.35);
      links += '<path d="M' + (xL - 6) + "," + y1 + " C" + (xL - bend) + "," + y1 + " " + (xL - bend) + "," + y2 + " " + (xL - 6) + "," + y2 +
        '" fill="none" stroke="#c2410c" stroke-opacity=".55" stroke-width="1.2" marker-end="url(#arr)"><title>Citation link</title></path>';
    });
    svg += '<g id="m-links"' + (S.map.links ? "" : ' style="display:none"') + ">" + links + "</g>";
    svg += '<rect x="' + (xR - 80) + '" y="' + (rootY - 26) + '" width="150" height="52" rx="10" fill="#1d1d1b"/>' +
      '<text x="' + (xR - 5) + '" y="' + (rootY - 6) + '" text-anchor="middle" style="fill:#f6f3ec;font:12px ui-monospace,monospace;letter-spacing:.12em">CLAIM</text>' +
      '<text x="' + (xR - 5) + '" y="' + (rootY + 12) + '" text-anchor="middle" style="fill:#f6f3ec;font-size:12px">' + esc(trunc(S.claim, 22)) + "<title>" + esc(S.claim) + "</title></text>";
    groups.forEach(function (g) {
      svg += '<circle cx="' + xB + '" cy="' + g.y + '" r="7" fill="#fbfaf6" stroke="#1d1d1b" stroke-width="1.5"/>' +
        '<text x="' + (xB - 14) + '" y="' + (g.y + 4) + '" text-anchor="end" style="font-size:12.5px">' + esc(DESIGNS[g.k].short) + " (" + g.items.length + ")</text>";
      g.items.forEach(function (s) {
        var r = 3 + s.weight * 0.7, c = STANCE_COLOR[stanceOf(s)];
        svg += '<g class="leaf" data-study="' + s.idx + '" tabindex="0" role="button" aria-label="' + esc(stanceOf(s) + ": " + s.title) + '">' +
          '<circle cx="' + xL + '" cy="' + pos[s.idx] + '" r="' + fmt(r, 1) + '" fill="' + c + '"/>' +
          '<text x="' + (xL + 14) + '" y="' + (pos[s.idx] + 4) + '" style="font-size:12px">' + esc(trunc(s.title, 52)) + '<tspan style="fill:#8a857a;font-family:ui-monospace,monospace;font-size:12px"> ' + (s.year || "") + "</tspan></text></g>";
      });
    });
    pane.innerHTML = '<div class="maptools"><button class="btn" type="button" data-zoom="1.25" aria-label="Zoom in">+</button><button class="btn" type="button" data-zoom="0.8" aria-label="Zoom out">−</button>' +
      '<button class="btn" type="button" data-zoom="0">Reset</button>' +
      '<span class="legend">' + STANCES.map(function (s) { return '<span><i style="background:' + STANCE_COLOR[s] + '"></i>' + s + "</span>"; }).join("") + '<span><i style="background:#c2410c;height:2px"></i>Cites</span></span>' +
      '<label><input type="checkbox" id="m-toggle"' + (S.map.links ? " checked" : "") + " /> Citation links (" + S.edges.length + ")</label></div>" +
      '<div class="mapbox" id="mapbox"><svg id="msvg" aria-label="Evidence map: claim, study design branches and studies coloured by stance">' +
      '<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#c2410c"/></marker></defs>' +
      '<g id="mg">' + svg + "</g></svg></div>" +
      '<p class="muted" style="font-size:12.5px;margin-top:8px">Drag or swipe to pan, pinch or use the buttons to zoom, and tap a study for details. Circle size follows evidence weight. ' +
      (S.edges.length ? S.edges.length + " citation link" + (S.edges.length > 1 ? "s" : "") + " connect studies in these results." : "No citation links were found between these results.") + "</p>";
    mapInit(W, H);
  }
  function mapInit(W, H) {
    var box = $("#mapbox"), g = $("#mg"), svgEl = $("#msvg");
    var bw = box.clientWidth || 800, bh = box.clientHeight || 560;
    svgEl.setAttribute("viewBox", "0 0 " + bw + " " + bh);
    var fit = function () { var s = Math.min(1, bw / W); S.map.scale = s; S.map.tx = (bw - W * s) / 2; S.map.ty = H * s < bh ? (bh - H * s) / 2 : 0; };
    if (!S.map.init || S.map.initKey !== S.claim + S.terms.join("|")) { fit(); S.map.init = true; S.map.initKey = S.claim + S.terms.join("|"); }
    var apply = function () { g.setAttribute("transform", "translate(" + S.map.tx + "," + S.map.ty + ") scale(" + S.map.scale + ")"); };
    var zoomAt = function (f, cx, cy) {
      var ns = Math.max(0.2, Math.min(4, S.map.scale * f)); f = ns / S.map.scale;
      S.map.tx = cx - (cx - S.map.tx) * f; S.map.ty = cy - (cy - S.map.ty) * f; S.map.scale = ns; apply();
    };
    apply();
    $$("[data-zoom]").forEach(function (b) {
      b.addEventListener("click", function () { var f = parseFloat(b.getAttribute("data-zoom")); if (!f) { fit(); apply(); } else zoomAt(f, bw / 2, bh / 2); });
    });
    $("#m-toggle").addEventListener("change", function (e) { S.map.links = e.target.checked; $("#m-links").style.display = S.map.links ? "" : "none"; });
    var pts = {}, start = null, moved = 0, pinch = null;
    var local = function (e) { var r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    box.addEventListener("pointerdown", function (e) {
      pts[e.pointerId] = local(e); moved = 0;
      var ids = Object.keys(pts);
      if (ids.length === 1) start = { x: pts[ids[0]].x, y: pts[ids[0]].y, tx: S.map.tx, ty: S.map.ty };
      if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
      box.classList.add("drag");
    });
    box.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = local(e);
      var ids = Object.keys(pts);
      if (ids.length === 2 && pinch) {
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch = d; moved = 99; return;
      }
      if (start) {
        var p = pts[e.pointerId], dx = p.x - start.x, dy = p.y - start.y;
        moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
        if (moved > 4) { if (box.setPointerCapture) try { box.setPointerCapture(e.pointerId); } catch (x) {} S.map.tx = start.tx + dx; S.map.ty = start.ty + dy; apply(); }
      }
    });
    var end = function (e) {
      delete pts[e.pointerId];
      var ids = Object.keys(pts);
      if (ids.length < 2) pinch = null;
      if (ids.length === 1) start = { x: pts[ids[0]].x, y: pts[ids[0]].y, tx: S.map.tx, ty: S.map.ty };
      if (!ids.length) { start = null; box.classList.remove("drag"); }
    };
    box.addEventListener("pointerup", function (e) {
      if (moved <= 4 && Object.keys(pts).length === 1) {
        var leaf = document.elementFromPoint(e.clientX, e.clientY);
        leaf = leaf && leaf.closest ? leaf.closest(".leaf") : null;
        if (leaf) openDrawer(+leaf.getAttribute("data-study"));
      }
      end(e);
    });
    box.addEventListener("pointercancel", end);
    box.addEventListener("wheel", function (e) { e.preventDefault(); var p = local(e); zoomAt(e.deltaY < 0 ? 1.1 : 0.9, p.x, p.y); }, { passive: false });
    box.addEventListener("keydown", function (e) {
      var l = e.target.closest && e.target.closest(".leaf");
      if (l && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openDrawer(+l.getAttribute("data-study")); }
    });
  }

  /* ---------- timeline ---------- */
  function viewTimeline(pane) {
    var ys = S.studies.filter(function (s) { return s.year; }).map(function (s) { return s.year; });
    var noYear = S.studies.length - ys.length;
    var maxY = Math.max.apply(null, ys), minY = Math.max(Math.min.apply(null, ys), maxY - 24);
    var bins = []; for (var y = minY; y <= maxY; y++) bins.push({ y: y, Supports: 0, Mixed: 0, Contradicts: 0, Unclear: 0 });
    S.studies.forEach(function (s) { if (!s.year) return; var b = bins[Math.max(0, s.year - minY)]; b[stanceOf(s)]++; });
    var oldest = Math.min.apply(null, ys);
    var top = Math.max.apply(null, bins.map(function (b) { return b.Supports + b.Mixed + b.Contradicts + b.Unclear; })) || 1;
    var W = 820, H = 280, L = 34, B = 30, T = 14, cw = (W - L - 10) / bins.length, bw = Math.max(3, cw * 0.7);
    var sy = function (v) { return (H - B - T) * v / top; };
    var svg = "";
    var step = top <= 5 ? 1 : Math.ceil(top / 5);
    for (var t = 0; t <= top; t += step) {
      var gy = H - B - sy(t);
      svg += '<line x1="' + L + '" x2="' + (W - 6) + '" y1="' + gy + '" y2="' + gy + '" stroke="#e4dfd3"/><text x="' + (L - 6) + '" y="' + (gy + 4) + '" text-anchor="end">' + t + "</text>";
    }
    var every = bins.length > 16 ? 5 : bins.length > 8 ? 2 : 1;
    bins.forEach(function (b, i) {
      var x = L + i * cw + (cw - bw) / 2, base = H - B;
      ["Supports", "Mixed", "Contradicts", "Unclear"].forEach(function (k) {
        if (!b[k]) return; var h = sy(b[k]); base -= h;
        svg += '<rect x="' + fmt(x, 1) + '" y="' + fmt(base, 1) + '" width="' + fmt(bw, 1) + '" height="' + fmt(h, 1) + '" fill="' + STANCE_COLOR[k] + '"' + (k === "Unclear" ? ' fill-opacity=".55"' : "") +
          "><title>" + (i === 0 && oldest < minY ? "≤" : "") + b.y + ": " + b[k] + " " + k.toLowerCase() + "</title></rect>";
      });
      if ((b.y % every === 0) || i === bins.length - 1) svg += '<text x="' + fmt(x + bw / 2, 1) + '" y="' + (H - 10) + '" text-anchor="middle">' + (i === 0 && oldest < minY ? "≤" : "") + b.y + "</text>";
    });
    svg += '<line x1="' + L + '" x2="' + (W - 6) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="#1d1d1b"/>';
    var recent = S.studies.filter(function (s) { return s.year && THIS_YEAR - s.year <= 5; }).length;
    pane.innerHTML = '<div class="panel chart"><p class="label">Studies per year, by stance</p><h2 class="sec-title">' + recent + " of " + S.studies.length + " studies are from the last five years.</h2>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Stacked bars of studies per year from ' + minY + " to " + maxY + ', coloured by stance">' + svg + "</svg>" +
      '<div class="legend" style="margin-top:8px">' + ["Supports", "Mixed", "Contradicts", "Unclear"].map(function (s) { return '<span><i style="background:' + STANCE_COLOR[s] + '"></i>' + s + "</span>"; }).join("") + "</div>" +
      (oldest < minY ? '<p class="muted" style="font-size:12.5px">The first bar gathers everything from ' + oldest + " to " + minY + ".</p>" : "") +
      (noYear ? '<p class="muted" style="font-size:12.5px">' + noYear + " record(s) have no year and are not shown.</p>" : "") + "</div>";
  }

  /* ---------- sources ---------- */
  function hbars(rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return r[1]; })) || 1;
    return '<div class="hbars">' + rows.map(function (r, i) {
      return '<div class="hbar' + (r[1] === max && i === rows.findIndex(function (x) { return x[1] === max; }) ? " top" : "") + '"><span>' + esc(r[0]) + '</span><div class="track"><div class="fill" style="width:' + (r[1] / max * 100) + '%"></div></div><b>' + r[1] + "</b></div>";
    }).join("") + "</div>";
  }
  function viewSources(pane) {
    var rows = DESIGN_ORDER.map(function (k) {
      var a = S.studies.filter(function (s) { return s.design === k; });
      return { k: k, n: a.length, s: a.filter(function (x) { return stanceOf(x) === "Supports"; }).length, c: a.filter(function (x) { return stanceOf(x) === "Contradicts"; }).length,
        w: a.reduce(function (t, x) { return t + x.weight; }, 0), cit: median(a.map(function (x) { return x.cites; })) };
    }).filter(function (r) { return r.n; });
    var dbs = ["Europe PMC", "OpenAlex", "Crossref"].map(function (d) { return [d, S.studies.filter(function (s) { return s.dbs.indexOf(d) >= 0; }).length]; });
    var oa = S.studies.filter(function (s) { return s.oa; }).length;
    pane.innerHTML = '<div class="panel"><p class="label">Study designs</p><h2 class="sec-title">Which kinds of study the evidence comes from</h2>' +
      hbars(rows.map(function (r) { return [DESIGNS[r.k].label, r.n]; })) + "</div>" +
      '<div class="panel"><div class="tablewrap"><table><thead><tr><th>Design</th><th class="n">Base weight</th><th class="n">Studies</th><th class="n">Supporting</th><th class="n">Contradicting</th><th class="n">Median cit.</th><th class="n">Total weight</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + esc(DESIGNS[r.k].label) + '</td><td class="n">' + DESIGNS[r.k].w + '</td><td class="n">' + r.n + '</td><td class="n">' + r.s + '</td><td class="n">' + r.c + '</td><td class="n">' + r.cit + '</td><td class="n">' + fmt(r.w) + "</td></tr>"; }).join("") +
      "</tbody></table></div></div>" +
      '<div class="panel"><p class="label">Databases</p><h2 class="sec-title">Where the records were found</h2>' + hbars(dbs) +
      '<p class="muted" style="font-size:13px;margin-top:12px">' + oa + " of " + S.studies.length + " records (" + pct(oa, S.studies.length) + "%) are open access. A record found in two databases counts in both.</p></div>";
  }

  /* ---------- limitations & method ---------- */
  function viewLimitations(pane, sum) {
    pane.innerHTML = '<div class="panel"><p class="label">Limitations</p><h2 class="sec-title">What this summary cannot tell you</h2><ul class="limits">' +
      limitations(sum).map(function (l) { return "<li><div><b>" + esc(l[0]) + "</b><span>" + esc(l[1]) + "</span></div></li>"; }).join("") + "</ul></div>";
  }
  function methodHTML() {
    return '<div class="panel method"><p class="label">Method</p><h2 class="sec-title">Every number on these pages comes from fixed, visible rules</h2>' +
      "<p><b>1. Key terms.</b> Words of the claim minus common stop-words (and generic verbs like increases, reduces, improves). Edit the chips to re-run the search.</p>" +
      "<p><b>2. Search.</b> Europe PMC (40 most cited), OpenAlex (25) and, when fewer than 15 relevant records remain, Crossref (20), queried live. Duplicates are merged by DOI, then by normalised title.</p>" +
      '<p><b>3. Relevance.</b> Each key term found in the title scores 2 and in the abstract 1. A record is kept when it scores at least 40% of the maximum (minimum 2).</p><div class="formula">relevance = Σ terms (2·inTitle + 1·inAbstract)     keep if ≥ max(2, 0.4 × 3 × terms)</div>' +
      "<p><b>4. Stance.</b> Only sentences containing a key term are read. Contradicting cues (" + esc(CONTRA_CUES.slice(0, 11).join(", ")) + ") are counted first and removed, then supporting cues (" + esc(SUPPORT_CUES.filter(function (c, i) { return i < 4 || [6, 8, 11, 12, 13, 14, 15, 16, 17].indexOf(i) >= 0; }).join(", ")) +
      "). Only supporting cues → Supports; only contradicting → Contradicts; both → whichever has at least twice as many, otherwise Mixed; none → Unclear. If the claim contains a negation (not, no, never…), Supports and Contradicts are swapped. Your override on any card replaces the automatic stance and recalculates everything.</p>" +
      '<p><b>5. Weight.</b></p><div class="formula">weight = design × recency × citations\n' +
      "design    meta-analysis/systematic review 5 · RCT 4 · review 3 · cohort/case-control 2.5\n          article 2 · preprint 1 · editorial/letter 0.5\n" +
      "recency   ≤5 years 1.0 · ≤10 years 0.85 · older or unknown 0.7\n" +
      "citations min(1.6, 1 + log10(1 + citedBy) / 4)</div>" +
      '<p><b>6. Leaning.</b> Supporting weight Ws and contradicting weight Wc (Mixed studies add half their weight to each).</p><div class="formula">agreement = max(Ws, Wc) / (Ws + Wc)\n' +
      "insufficient  if fewer than 3 studies with a stance, or Ws + Wc < 5\n" +
      "supporting / contradicting  if agreement ≥ 0.65 (the larger side)\n" +
      "divided       otherwise</div>" +
      '<p><b>7. Confidence.</b> Up to 6 points.</p><div class="formula">weight     Ws + Wc ≥ 25 → 2 · ≥ 10 → 1\n' +
      "design     meta-analyses + RCTs with a stance ≥ 3 → 2 · ≥ 1 → 1\n" +
      "agreement  ≥ 0.80 → 2 · ≥ 0.65 → 1\n" +
      "High 5–6 · Moderate 3–4 · Low 0–2 · always Low when insufficient</div>" +
      "<p><b>8. Citation links.</b> Reference lists of the 10 most cited Europe PMC records, plus OpenAlex referenced works, are matched against the results by DOI or database id.</p>" +
      "<p>VERITAS never labels a claim true or false. A leaning describes how the retrieved literature splits, which can reflect publication bias, research fashion or search wording as much as the underlying truth.</p></div>";
  }
  function viewMethod(pane) { pane.innerHTML = methodHTML(); }

  /* ---------- export & print ---------- */
  function exportJSON() {
    var sum = summarize();
    var data = {
      tool: "VERITAS Scientific Evidence Lab", claim: S.claim, keyTerms: S.terms, negatedClaim: S.negated, fetchedAt: S.fetchedAt && S.fetchedAt.toISOString(),
      summary: { leans: sum.lean, confidence: sum.conf, confidencePoints: sum.pts, counts: sum.counts, supportingWeight: +fmt(sum.Ws, 2), contradictingWeight: +fmt(sum.Wc, 2), agreement: +fmt(sum.agree, 3), strongDesigns: sum.strong, medianYear: sum.medianYear },
      limitations: limitations(sum).map(function (l) { return l[0] + ": " + l[1]; }),
      studies: S.studies.map(function (s) {
        return { title: s.title, authors: s.authors, journal: s.journal, year: s.year, doi: s.doi || null, europePmc: s.epmcId ? s.epmcSource + "/" + s.epmcId : null, openAlex: s.oaId || null,
          link: studyLink(s), design: DESIGNS[s.design].label, citations: s.cites, openAccess: s.oa, stanceAuto: s.auto, stanceOverride: s.override || null, weight: +fmt(s.weight, 3), sentence: s.sentence, databases: s.dbs };
      }),
      citationLinks: S.edges.map(function (e) { return { citing: S.studies[e.from].title, cited: S.studies[e.to].title }; })
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "veritas-" + S.claim.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50) + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function printView() {
    if (!S.studies.length) { window.print(); return; }
    var pane = $("#pane"), sum = summarize(), tmp = document.createElement("div");
    viewOverview(tmp, sum);
    var list = S.studies.slice().sort(function (a, b) { return b.weight - a.weight; });
    pane.innerHTML = '<h1 style="font-size:26px">' + esc(S.claim) + "</h1>" + tmp.innerHTML.replace(/<div class="panel"><p class="label">Heaviest studies[\s\S]*$/, "") +
      ["Supports", "Contradicts", "Mixed", "Unclear"].map(function (k) {
        var a = list.filter(function (s) { return stanceOf(s) === k; });
        return a.length ? '<h2 style="margin-top:20px">' + k + " (" + a.length + ")</h2>" + a.map(card).join("") : "";
      }).join("");
    var lim = document.createElement("div"); viewLimitations(lim, sum);
    pane.insertAdjacentHTML("beforeend", lim.innerHTML + methodHTML());
    setTimeout(function () { window.print(); }, 60);
  }
  window.addEventListener("afterprint", function () { if (!$("#view-results").hidden && !S.loading) renderResults(); });

  /* ---------- events ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target : e.target.parentNode;
    var el;
    if ((el = t.closest("[data-ex]"))) { $("#claim").value = el.getAttribute("data-ex"); go(el.getAttribute("data-ex")); return; }
    if (t.closest("#go")) { go($("#claim").value); return; }
    if ((el = t.closest("[data-rm]"))) {
      if (S.terms.length <= 1) return;
      var nt = S.terms.slice(); nt.splice(+el.getAttribute("data-rm"), 1); setTerms(nt); return;
    }
    if (t.closest("[data-retry]")) { S.claim = ""; route(); return; }
    if ((el = t.closest("button[data-study]"))) { openDrawer(+el.getAttribute("data-study")); return; }
    if (t.closest("#drawer-close")) { closeDrawer(); return; }
    if (t.closest("#export")) { if (S.studies.length) exportJSON(); return; }
    if (t.closest("#print")) { printView(); return; }
    if (t.closest("#clear-recent")) { try { localStorage.removeItem("veritas.recent"); } catch (x) {} renderHome(); return; }
  });
  document.addEventListener("change", function (e) {
    var t = e.target, id = t.id;
    if (t.hasAttribute && t.hasAttribute("data-ov")) {
      var st = S.studies[+t.getAttribute("data-ov")]; if (!st) return;
      st.override = t.value || null;
      var y = window.scrollY; renderResults(); window.scrollTo(0, y); return;
    }
    if (id === "f-type") S.filters.type = t.value;
    else if (id === "f-sort") S.filters.sort = t.value;
    else return;
    renderLists();
  });
  document.addEventListener("input", function (e) {
    var id = e.target.id;
    if (id === "f-year") S.filters.yearFrom = e.target.value;
    else if (id === "f-cites") S.filters.minCites = e.target.value;
    else return;
    renderLists();
  });
  document.addEventListener("keydown", function (e) {
    var t = e.target;
    if (t.id === "claim" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(t.value); }
    if (t.id === "term-add" && e.key === "Enter") {
      var v = t.value.toLowerCase().replace(/[^a-z0-9\- ]+/g, " ").trim();
      if (v && S.terms.indexOf(v) < 0) setTerms(S.terms.concat([v]));
    }
    if (e.key === "Escape") closeDrawer();
  });

  window.addEventListener("hashchange", route);
  route();

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () { /* offline shell unavailable */ }); });
  }
})();
