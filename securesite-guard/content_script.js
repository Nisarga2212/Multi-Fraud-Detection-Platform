// content.js

// ---------------------- Utility functions (as before) ----------------------
function debounce(fn, wait = 300) {
  let t;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}

function stringEntropy(s) {
  if (!s) return 0;
  const set = new Set([...s]);
  let H = 0;
  for (const ch of set) {
    const p = s.split(ch).length - 1;
    const prob = p / s.length;
    if (prob > 0) H -= prob * Math.log2(prob);
  }
  return H;
}

async function sha1Hex(str) {
  const data = new TextEncoder().encode(str);
  const hashBuffer = await crypto.subtle.digest("SHA-1", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

async function checkPwnedHIBP(password) {
  try {
    const sha1 = await sha1Hex(password);
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const resp = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`);
    if (!resp.ok) return { error: true };
    const text = await resp.text();
    for (const line of text.split("\n")) {
      const [hashSuffix, count] = line.trim().split(":");
      if (hashSuffix && hashSuffix.toUpperCase() === suffix)
        return { pwned: true, count: parseInt(count || "0", 10) };
    }
    return { pwned: false, count: 0 };
  } catch (e) {
    return { error: true, errorMessage: e.message };
  }
}

function fallbackStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(5, score);
}

function setInlineNote(el, text, bg = "#fff3cd", color = "#856404") {
  if (!el || !el.parentNode) return;
  let note = el._secureNote;
  if (!note) {
    note = document.createElement("div");
    note.style.cssText =
      `background:${bg};color:${color};border:1px solid rgba(0,0,0,0.06);padding:6px;margin-top:6px;font-size:12px;border-radius:4px;max-width:100%`;
    el.parentNode.insertBefore(note, el.nextSibling);
    el._secureNote = note;
  }
  note.textContent = text;
}

function removeInlineNote(el) {
  if (el && el._secureNote) {
    el._secureNote.remove();
    el._secureNote = null;
  }
}

function showTopBanner(msg, severity = "warn") {
  if (document.getElementById("securesite-guard-banner")) return;
  const banner = document.createElement("div");
  banner.id = "securesite-guard-banner";
  const background = severity === "danger" ? "#f8d7da" : "#fff3cd";
  const color = severity === "danger" ? "#721c24" : "#856404";
  banner.style.cssText =
    `position:fixed;top:0;left:0;right:0;background:${background};color:${color};padding:10px;z-index:999999;border-bottom:1px solid rgba(0,0,0,0.06);text-align:center;font-weight:600`;
  banner.textContent = msg;
  const close = document.createElement("button");
  close.textContent = "Dismiss";
  close.style.cssText =
    "margin-left:12px;padding:3px 8px;border:none;cursor:pointer;border-radius:4px";
  close.onclick = () => banner.remove();
  banner.appendChild(close);
  document.documentElement.prepend(banner);
  setTimeout(() => banner.remove(), 25000);
}

// ---------------------- Feature extraction for heuristic ----------------------
function urlFeatures(url) {
  try {
    const u = new URL(url);
    const host = u.hostname;
    const path = u.pathname || "";
    const q = u.search || "";
    return {
      url_len: url.length,
      host_len: host.length,
      path_len: path.length,
      query_len: q.length,
      count_dot: (host.match(/\./g) || []).length,
      count_dash: (url.match(/-/g) || []).length,
      count_at: (url.match(/@/g) || []).length,
      count_qm: (url.match(/\?/g) || []).length,
      count_eq: (url.match(/=/g) || []).length,
      count_digits: (url.match(/\d/g) || []).length,
      count_letters: (url.match(/[A-Za-z]/g) || []).length,
      num_subdirs: (path.match(/\//g) || []).length,
      entropy: stringEntropy(url),
      protocol: u.protocol.replace(":", ""),
      hostname: host
    };
  } catch {
    return null;
  }
}

function heuristicScore(url) {
  const f = urlFeatures(url);
  if (!f) return 0;
  let score = 0;
  score += Math.min(1, (f.url_len - 50) / 150);
  score += Math.min(1, f.count_digits / 10);
  score += Math.min(1, f.count_dash / 4);
  score += Math.min(1, f.num_subdirs / 4);
  score += Math.min(1, (5 - Math.log2(Math.max(1, f.entropy))) / 5);
  if (f.count_dash >= 2) score += 0.5;
  if (f.count_at > 0) score += 0.5;
  try {
    if (!new URL(url).protocol.startsWith("https")) score += 0.8;
  } catch {}
  return Math.min(1, score / 3.5);
}

function computeTrustScore() {
  let trust = 0;
  if (location.protocol === "https:") trust += 0.5;
  if (document.querySelector('link[rel*="icon"]')) trust += 0.3;
  const metas = Array.from(document.querySelectorAll("meta[name], meta[property]"))
    .map(m => (m.content || "").toLowerCase());
  if (metas.some(c =>
    c.includes("organization") || c.includes("og:site_name") ||
    c.includes("twitter:site") || c.includes("brand")
  )) trust += 0.3;
  const scripts = Array.from(document.scripts).map(s => s.src || "");
  if (scripts.some(src =>
    src.includes("googletagmanager") || src.includes("google-analytics") ||
    src.includes("cdn.jsdelivr.net") || src.includes("cloudflare")
  )) trust += 0.3;
  return Math.min(1, trust);
}

function isSearchEngine(hostname) {
  const engines = [
    "www.google.com","google.com","www.bing.com","bing.com",
    "search.yahoo.com","www.yahoo.com","duckduckgo.com",
    "yandex.ru","yandex.com","www.baidu.com","baidu.com"
  ];
  return engines.includes(hostname);
}

function isTrustedDomain(hostname) {
  const trusted = [
    "amazon.com","amazon.in","flipkart.com","myntra.com","ajio.com",
    "paypal.com","google.com","youtube.com","apple.com","microsoft.com","adobe.com","facebook.com","instagram.com","linkedin.com","x.com","twitter.com"
  ];
  return trusted.some(d => hostname === d || hostname.endsWith("." + d));
}

// ---------------------- ML Model integration ----------------------
// We'll use ONNX Runtime Web for inference
// Include orth.min.js in your extension (or load via CDN if allowed)
let onnxSession = null;

async function loadONNXModel() {
  if (onnxSession) return onnxSession;
  // model file packaged in extension under “models/phish_url.onnx”
  const modelUrl = chrome.runtime.getURL("models/phish_url.onnx");
  onnxSession = await ort.InferenceSession.create(modelUrl);
  console.log("✅ Loaded ONNX phishing-URL model");
  return onnxSession;
}

// Build input tensor for model: for simplicity we pass URL as string input or numeric vector if model expects features
// This example assumes model expects a string input of URL (check your pre-trained model docs)
async function mlPredictUrl(url) {
  try {
    const session = await loadONNXModel();
    const tensor = new ort.Tensor("string", [url], [1]);
    const results = await session.run({ "inputs": tensor });
    // Depending on model, rename key accordingly; assume output key "probabilities"
    const probs = results["probabilities"].data;
    const phishingProb = probs[1];  // index 1 = phishing class
    return phishingProb;
  } catch (e) {
    console.warn("ML model inference failed:", e);
    // fallback to 0.5 (neutral)
    return 0.5;
  }
}

// ---------------------- Combined page check ----------------------
async function runPagePhishCheck() {
  const url = location.href;
  const hostname = location.hostname.toLowerCase();

  if (isSearchEngine(hostname) || isTrustedDomain(hostname)) {
    console.debug("SecureSite Guard: trusted/search domain, skipping:", hostname);
    return;
  }

  const heuristic = heuristicScore(url);
  const mlProb = await mlPredictUrl(url);

  // Combine: weighted average (you might adjust weights)
  const combined = heuristic * 0.3 + mlProb * 0.7;

  console.debug("SecureSite Guard: heuristic=", heuristic.toFixed(3),
                "mlProb=", mlProb.toFixed(3),
                "combined=", combined.toFixed(3));

  if (combined >= 0.8) {
    showTopBanner("⚠️ DANGEROUS: This site appears highly suspicious. Avoid entering credentials.", "danger");
    const pwFields = document.querySelectorAll('input[type="password"]');
    pwFields.forEach(pw => setInlineNote(pw, "⚠️ High-risk site detected. Do not enter credentials."));
  } else if (combined >= 0.55) {
    showTopBanner("⚠️ Caution: This site may be unsafe. Verify the URL carefully.", "warn");
    const pw = document.querySelector('input[type="password"]');
    if (pw) setInlineNote(pw, "⚠️ This site may be unsafe. Verify URL before logging in.");
  } else {
    console.debug("SecureSite Guard: site appears safe (combined=", combined.toFixed(3), ")");
  }
}

// ---------------------- Password watcher logic (as before) ----------------------
async function handlePasswordInputEvent(e) {
  const el = e.target;
  const pw = el.value || "";
  if (!pw) return removeInlineNote(el);

  chrome.runtime.sendMessage({ type: "getSettings" }, async (settings) => {
    const enableStrength = settings?.enableStrength ?? true;
    const enableBreach = settings?.enableBreachCheck ?? true;

    let strengthScore = null;
    if (window.zxcvbn) {
      try {
        const z = window.zxcvbn(pw);
        strengthScore = z.score;
      } catch {}
    }
    if (strengthScore === null && enableStrength) {
      strengthScore = Math.max(0, Math.min(5, fallbackStrength(pw)));
    }

    const strengthTextMap = ["Very weak","Weak","Okay","Good","Strong","Excellent"];
    const strengthText = strengthScore !== null
      ? strengthTextMap[Math.min(5, Math.round(strengthScore))] : "—";

    setInlineNote(el, `Strength: ${strengthText} — checking breach status...`);

    if (enableBreach) {
      const res = await checkPwnedHIBP(pw);
      if (res.error) {
        setInlineNote(el, `Strength: ${strengthText}. Could not check breach (network).`);
        return;
      }
      if (res.pwned) {
        setInlineNote(el, `⚠️ This password has appeared in breaches ${res.count} times. Change it!`);
      } else {
        setInlineNote(el, `✅ Strength: ${strengthText}. Not found in known breaches. Use MFA.`);
      }
    } else {
      setInlineNote(el, `Strength: ${strengthText}. Breach check disabled in settings.`);
    }
  });
}

function attachPasswordWatchers() {
  const inputs = document.querySelectorAll('input[type="password"]');
  for (const input of inputs) {
    if (input._ssg_attached) continue;
    input.addEventListener("input", debounce(handlePasswordInputEvent, 600));
    input._ssg_attached = true;
  }
}
const mo = new MutationObserver(() => attachPasswordWatchers());
mo.observe(document, { childList: true, subtree: true });

attachPasswordWatchers();
runPagePhishCheck();
