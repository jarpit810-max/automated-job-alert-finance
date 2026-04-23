// ============================================================
//  AUTOMATED DAILY JOB ALERT SYSTEM
//  Author: Arpit Jain | CMA | Finance Professional
//  GitHub: github.com/YOUR_USERNAME/automated-job-alert-finance
//  License: MIT
//
//  SETUP INSTRUCTIONS:
//  1. Paste this script into script.google.com
//  2. Fill in YOUR details in the CONFIG section below
//  3. Get a free SerpApi key at serpapi.com
//  4. Run checkKeys()         — verify API key works
//  5. Run createJobsLabel()   — creates Gmail 'Jobs' label
//  6. Run setupTrackerSheet() — creates Google Sheet tracker
//  7. Run backfillAllPastJobs() — loads historical jobs into sheet
//  8. Run setupDailyTrigger() — sets 7 AM IST daily automation
//  9. Run testSendNow()       — sends test email to verify format
//  10. Approve Gmail permissions when prompted (one-time)
// ============================================================

// ── API KEYS — replace with your own SerpApi keys ────────────
var KEY_PRIMARY = "YOUR_SERPAPI_PRIMARY_KEY";
var KEY_BACKUP  = "YOUR_SERPAPI_BACKUP_KEY";
var CURRENT_KEY = "";

// ── CONFIG — fill in your details ────────────────────────────
var RECIPIENT   = "YOUR_EMAIL@gmail.com";
var FORWARD_TO  = "FORWARD_EMAIL@gmail.com";
var SENDER_NAME = "YOUR_NAME Job Alert Bot";
var TRIGGER_HR  = 7;
var LABEL_NAME  = "Jobs";
var MIN_SALARY  = 6;
var MAX_PER_CAT = 5;
var SHEET_NAME  = "Job Tracker";

var PROFILES = [
  { cat: "FP&A",                       p: 1, fit: 92, chance: 75, color: "#14532d", bg: "#dcfce7", badge: "P1 - Top Priority",  query: "FP&A Analyst India" },
  { cat: "Controllership",             p: 1, fit: 90, chance: 70, color: "#14532d", bg: "#dcfce7", badge: "P1 - Top Priority",  query: "Controllership Analyst India" },
  { cat: "Fixed Asset Accounting",     p: 2, fit: 95, chance: 85, color: "#1e3a8a", bg: "#dbeafe", badge: "P2 - High Priority", query: "Fixed Asset Accounting Analyst India" },
  { cat: "Management & Cost Acctg",    p: 2, fit: 88, chance: 78, color: "#1e3a8a", bg: "#dbeafe", badge: "P2 - High Priority", query: "Cost Accountant CMA India" },
  { cat: "MIS & Financial Reporting",  p: 2, fit: 85, chance: 80, color: "#1e3a8a", bg: "#dbeafe", badge: "P2 - High Priority", query: "MIS Finance Analyst India" },
  { cat: "Month-End Close / R2R",      p: 2, fit: 83, chance: 76, color: "#1e3a8a", bg: "#dbeafe", badge: "P2 - High Priority", query: "Record to Report Analyst India" },
  { cat: "Finance Operations / GCC",   p: 3, fit: 80, chance: 82, color: "#78350f", bg: "#fef3c7", badge: "P3 - Explore",       query: "Finance Operations Analyst GCC India" },
  { cat: "Internal Audit",             p: 3, fit: 78, chance: 72, color: "#78350f", bg: "#fef3c7", badge: "P3 - Explore",       query: "Internal Audit Associate India" },
  { cat: "Budgeting & Forecasting",    p: 3, fit: 80, chance: 68, color: "#78350f", bg: "#fef3c7", badge: "P3 - Explore",       query: "Budgeting Forecasting Finance Analyst India" },
  { cat: "Accounts & General Ledger",  p: 3, fit: 75, chance: 85, color: "#78350f", bg: "#fef3c7", badge: "P3 - Explore",       query: "General Ledger Finance Analyst India" }
];

function sendDailyJobAlert() {
  Logger.log("===== START =====");
  CURRENT_KEY = pickWorkingKey();
  if (!CURRENT_KEY) {
    sendFallbackEmail();
    labelAndForward();
    return;
  }
  var seen  = loadSeen();
  var today = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd");
  var results = {}, totalJobs = 0, blocked = { exp: 0, sal: 0, dup: 0 };

  for (var i = 0; i < PROFILES.length; i++) {
    var prof = PROFILES[i];
    var raw = serpFetch(prof.query);
    if (raw === "EXHAUSTED") {
      CURRENT_KEY = KEY_BACKUP;
      raw = serpFetch(prof.query);
      if (raw === "EXHAUSTED") { results[prof.cat] = []; continue; }
    }
    var afterExp = expFilter(raw);
    blocked.exp += raw.length - afterExp.length;
    var afterSal = salFilter(afterExp);
    blocked.sal += afterExp.length - afterSal.length;
    var fresh = [];
    for (var j = 0; j < afterSal.length; j++) {
      var k = jobKey(afterSal[j]);
      if (!seen[k]) { seen[k] = today; fresh.push(afterSal[j]); }
      else blocked.dup++;
    }
    fresh = fresh.slice(0, MAX_PER_CAT);
    results[prof.cat] = fresh;
    totalJobs += fresh.length;
    Utilities.sleep(300);
  }

  saveSeen(seen);
  if (totalJobs > 0) logJobsToSheet(results);
  if (totalJobs > 0) sendTableEmail(results, totalJobs, blocked);
  else sendFallbackEmail();
  labelAndForward();
  Logger.log("===== END =====");
}

function pickWorkingKey() {
  var r1 = getCredits(KEY_PRIMARY);
  if (r1 > 0) return KEY_PRIMARY;
  var r2 = getCredits(KEY_BACKUP);
  if (r2 > 0) return KEY_BACKUP;
  return "";
}

function getCredits(key) {
  try {
    var resp = UrlFetchApp.fetch("https://serpapi.com/account.json?api_key=" + key, { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return 0;
    var data = JSON.parse(resp.getContentText());
    if (typeof data.total_searches_left  === "number") return data.total_searches_left;
    if (typeof data.plan_searches_left   === "number") return data.plan_searches_left;
    if (typeof data.searches_per_month   === "number") return data.searches_per_month;
    if (!data.error) return 50;
    return 0;
  } catch(e) { return 0; }
}

function serpFetch(query) {
  try {
    var url = "https://serpapi.com/search.json?engine=google_jobs"
            + "&q=" + encodeURIComponent(query)
            + "&location=India&hl=en&gl=in&chips=date_posted:3days"
            + "&api_key=" + CURRENT_KEY;
    var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    var code = resp.getResponseCode();
    var body = resp.getContentText();
    if (code === 429) return "EXHAUSTED";
    if (code !== 200) return [];
    var data = JSON.parse(body);
    if (data.error) {
      if (data.error.toLowerCase().indexOf("out_of_searches") > -1 ||
          data.error.toLowerCase().indexOf("credit") > -1) return "EXHAUSTED";
      return [];
    }
    var jobs = [];
    (data.jobs_results || []).forEach(function(j) {
      var lnk = bestLink(j);
      jobs.push({ title: j.title || "N/A", company: j.company_name || "N/A",
        loc: j.location || "India", link: lnk.url, src: lnk.src,
        desc: j.description ? j.description.substring(0,500) : "",
        date: j.detected_extensions && j.detected_extensions.posted_at ? j.detected_extensions.posted_at : "Today",
        salary: getSalary(j) });
    });
    return jobs;
  } catch(e) { return []; }
}

function bestLink(j) {
  var boards = ["naukri","linkedin","indeed","glassdoor","shine","foundit","iimjobs","unstop","monster","hirist"];
  if (j.apply_options) {
    for (var b = 0; b < boards.length; b++)
      for (var a = 0; a < j.apply_options.length; a++)
        if (j.apply_options[a].link && j.apply_options[a].link.toLowerCase().indexOf(boards[b]) > -1)
          return { url: j.apply_options[a].link, src: boards[b].charAt(0).toUpperCase() + boards[b].slice(1) };
    if (j.apply_options[0] && j.apply_options[0].link)
      return { url: j.apply_options[0].link, src: j.apply_options[0].title || "Apply" };
  }
  if (j.related_links)
    for (var r = 0; r < j.related_links.length; r++)
      if (j.related_links[r].link && j.related_links[r].link.indexOf("google.com/search") === -1)
        return { url: j.related_links[r].link, src: j.related_links[r].text || "Apply" };
  return { url: "https://www.google.com/search?q=" + encodeURIComponent(j.title + " " + j.company_name + " job India") + "&ibp=htl;jobs", src: "Google" };
}

function expFilter(jobs) {
  return jobs.filter(function(j) {
    var t = (j.title + " " + j.desc).toLowerCase();
    var keep = [/\b0\s*[-to]\s*[1-9]\d*\s*(years?|yrs?)\b/i,/\b1\s*[-to]\s*[2-9]\d*\s*(years?|yrs?)\b/i,
      /\bfresher\b/i,/\bentry[\s-]?level\b/i,/\bjunior\b/i,/\bno\s*(prior\s*)?experience\s*(required|needed)\b/i,/\brecent\s*graduate\b/i];
    for (var i = 0; i < keep.length; i++) if (keep[i].test(t)) return true;
    var blk = [/\b[2-9]\s*[-to]\s*\d+\s*(years?|yrs?)/i,/\b[2-9]\d*\s*\+\s*(years?|yrs?)/i,
      /\b(minimum|min)\.?\s*(of\s*)?[2-9]\d*\s*(years?|yrs?)/i,/\bat\s*least\s*[2-9]\d*\s*(years?|yrs?)/i,
      /\b(experience|exp)\s*(of\s*)?[-:]\s*[2-9]\d*\s*(years?|yrs?)/i,/\b[2-9]\s*to\s*\d+\s*(years?|yrs?)/i,
      /\b([2-9]|[1-9]\d)\s*(years?|yrs?)\s*(of\s*)?(relevant\s*)?(exp|experience)\b/i,/\b(with|having)\s*[2-9]\d*\s*\+?\s*(years?|yrs?)/i];
    for (var k = 0; k < blk.length; k++) if (blk[k].test(t)) return false;
    return true;
  });
}

function getSalary(j) {
  if (j.detected_extensions && j.detected_extensions.salary) return j.detected_extensions.salary;
  if (!j.description) return null;
  var pats = [/(\d+(?:\.\d+)?)\s*[-to]+\s*(\d+(?:\.\d+)?)\s*(lpa|lakh|lac)/i,/(\d+(?:\.\d+)?)\s*(lpa|lakh|lac)/i];
  for (var i = 0; i < pats.length; i++) { var m = j.description.match(pats[i]); if (m) return m[0]; }
  return null;
}

function salFilter(jobs) {
  return jobs.filter(function(j) {
    var t = (j.desc + " " + (j.salary || "")).toLowerCase();
    var rm = t.match(/(\d+(?:\.\d+)?)\s*[-to]+\s*(\d+(?:\.\d+)?)\s*(lpa|lakh|lac)/i);
    var sm = t.match(/(\d+(?:\.\d+)?)\s*(lpa|lakh|lac)/i);
    if (rm && parseFloat(rm[2]) < MIN_SALARY) return false;
    if (!rm && sm && parseFloat(sm[1]) < MIN_SALARY) return false;
    return true;
  });
}

function jobKey(j) { return (j.title + j.company).toLowerCase().replace(/[^a-z0-9]/g, ""); }

function loadSeen() {
  var raw = PropertiesService.getScriptProperties().getProperty("seen_jobs");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch(e) { return {}; }
}

function saveSeen(seen) {
  var cut = new Date(); cut.setDate(cut.getDate() - 30);
  var out = {};
  Object.keys(seen).forEach(function(k) { if (new Date(seen[k]) >= cut) out[k] = seen[k]; });
  PropertiesService.getScriptProperties().setProperty("seen_jobs", JSON.stringify(out));
}

function sendTableEmail(results, total, blocked) {
  var today = Utilities.formatDate(new Date(), "Asia/Kolkata", "EEEE, d MMMM yyyy");
  var subject = "Job Alert: " + total + " Fresh Jobs — " + today;
  var p1 = 0, p2 = 0, p3 = 0;
  PROFILES.forEach(function(p) {
    var n = (results[p.cat] || []).length;
    if (p.p === 1) p1 += n; else if (p.p === 2) p2 += n; else p3 += n;
  });
  var fp = [];
  if (blocked.exp > 0) fp.push(blocked.exp + " removed (exp 2+ yrs)");
  if (blocked.sal > 0) fp.push(blocked.sal + " removed (below " + MIN_SALARY + " LPA)");
  if (blocked.dup > 0) fp.push(blocked.dup + " skipped (already sent)");
  var fNote = fp.length ? '<div style="background:#fefce8;border-left:4px solid #ca8a04;padding:10px 16px;margin-bottom:20px;border-radius:0 6px 6px 0;font-size:12px;color:#713f12;"><strong>Filters applied today:</strong> ' + fp.join(" &nbsp;|&nbsp; ") + '</div>' : "";

  var sections = PROFILES.map(function(prof) {
    var jobs = results[prof.cat] || [];
    if (jobs.length === 0) {
      return '<div style="margin-bottom:12px;padding:10px 14px;background:#f9fafb;border-radius:6px;">'
           + '<span style="font-size:11px;font-weight:700;color:' + prof.color + ';background:' + prof.bg + ';padding:3px 9px;border-radius:10px;">' + prof.badge + '</span>'
           + ' &nbsp;<strong style="font-size:13px;color:#111;">' + prof.cat + '</strong>'
           + ' &nbsp;<span style="font-size:12px;color:#9ca3af;">— No new listings today</span></div>';
    }
    var rows = jobs.map(function(job, i) {
      var sal = job.salary ? '<span style="font-size:11px;font-weight:700;color:#166534;background:#dcfce7;padding:2px 7px;border-radius:8px;">' + job.salary + '</span>' : '<span style="font-size:11px;color:#d1d5db;">—</span>';
      return '<tr style="background:' + (i%2===0?'#ffffff':'#f8faff') + ';">'
        + '<td style="padding:10px 12px;font-size:13px;font-weight:600;border-bottom:1px solid #e5e7eb;"><a href="' + job.link + '" style="color:#1d4ed8;text-decoration:none;">' + job.title + '</a></td>'
        + '<td style="padding:10px 12px;font-size:13px;color:#374151;border-bottom:1px solid #e5e7eb;">' + job.company + '</td>'
        + '<td style="padding:10px 12px;font-size:12px;color:#6b7280;border-bottom:1px solid #e5e7eb;">' + job.loc + '</td>'
        + '<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;">' + sal + '</td>'
        + '<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;"><span style="font-size:11px;font-weight:700;color:' + prof.color + ';background:' + prof.bg + ';padding:2px 8px;border-radius:8px;">' + prof.fit + '% fit</span></td>'
        + '<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;"><span style="font-size:11px;font-weight:700;color:#92400e;background:#fef3c7;padding:2px 8px;border-radius:8px;">' + prof.chance + '%</span></td>'
        + '<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;font-size:11px;color:#9ca3af;">' + job.date + '</td>'
        + '<td style="padding:10px 12px;border-bottom:1px solid #e5e7eb;"><a href="' + job.link + '" style="display:inline-block;background:#1e293b;color:#fff;font-size:11px;font-weight:700;padding:5px 12px;border-radius:5px;text-decoration:none;">Apply &#8594; ' + job.src + '</a></td></tr>';
    }).join("");
    return '<div style="margin-bottom:28px;">'
      + '<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;"><tr>'
      + '<td><span style="font-size:11px;font-weight:700;color:' + prof.color + ';background:' + prof.bg + ';padding:4px 11px;border-radius:10px;">' + prof.badge + '</span><br>'
      + '<span style="font-size:16px;font-weight:700;color:#111827;">' + prof.cat + '</span></td>'
      + '<td style="text-align:right;font-size:12px;color:#6b7280;">' + jobs.length + ' new job' + (jobs.length>1?'s':'') + ' today</td></tr></table>'
      + '<div style="overflow-x:auto;border-radius:8px;border:1px solid #e5e7eb;">'
      + '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;min-width:640px;">'
      + '<thead><tr style="background:#f1f5f9;">'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Role Title</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Company</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Location</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Salary</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Your Fit</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Selection %</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Posted</th>'
      + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Apply</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }).join('<hr style="border:none;border-top:1px solid #e5e7eb;margin:4px 0 24px;">');

  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif;">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;"><tr><td style="padding:32px 28px 28px;">'
    + '<div style="font-size:11px;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;margin-bottom:8px;">Daily Job Intelligence &nbsp;|&nbsp; ' + today + '</div>'
    + '<div style="font-size:26px;font-weight:800;color:#f8fafc;line-height:1.3;">Daily Job Alert<br><span style="color:#38bdf8;">10 Profiles | Filtered | Fresh Only</span></div>'
    + '<div style="margin-top:8px;font-size:13px;color:#94a3b8;">Exp starts 0&ndash;1 yr &nbsp;|&nbsp; Salary ' + MIN_SALARY + ' LPA+ &nbsp;|&nbsp; No repeats</div>'
    + '<table style="margin-top:20px;" cellpadding="0" cellspacing="0"><tr>'
    + '<td style="padding-right:10px;"><div style="background:rgba(255,255,255,0.06);border-radius:8px;padding:12px 16px;text-align:center;"><div style="font-size:22px;font-weight:800;color:#f8fafc;">' + total + '</div><div style="font-size:10px;color:#94a3b8;">Total Jobs</div></div></td>'
    + '<td style="padding-right:10px;"><div style="background:rgba(16,185,129,0.15);border-radius:8px;padding:12px 16px;text-align:center;"><div style="font-size:22px;font-weight:800;color:#6ee7b7;">' + p1 + '</div><div style="font-size:10px;color:#94a3b8;">Priority 1</div></div></td>'
    + '<td style="padding-right:10px;"><div style="background:rgba(56,189,248,0.15);border-radius:8px;padding:12px 16px;text-align:center;"><div style="font-size:22px;font-weight:800;color:#7dd3fc;">' + p2 + '</div><div style="font-size:10px;color:#94a3b8;">Priority 2</div></div></td>'
    + '<td><div style="background:rgba(251,191,36,0.15);border-radius:8px;padding:12px 16px;text-align:center;"><div style="font-size:22px;font-weight:800;color:#fcd34d;">' + p3 + '</div><div style="font-size:10px;color:#94a3b8;">Priority 3</div></div></td>'
    + '</tr></table></td></tr></table>'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="max-width:860px;margin:0 auto;"><tr><td style="padding:22px 18px 8px;">'
    + '<div style="background:#ffffff;border-radius:12px;padding:26px;box-shadow:0 1px 8px rgba(0,0,0,0.06);">'
    + '<div style="font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:1px;text-transform:uppercase;margin-bottom:16px;padding-bottom:12px;border-bottom:2px solid #f1f5f9;">Sorted by priority | Experience verified | Direct apply links</div>'
    + fNote + sections + '</div></td></tr></table>'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="max-width:860px;margin:0 auto;"><tr><td style="padding:12px 18px 32px;">'
    + '<div style="text-align:center;font-size:11px;color:#94a3b8;line-height:1.8;">Sent daily at 7:00 AM IST | CMA Finance Professional | Label: <strong style="color:#64748b;">Jobs</strong><br>'
    + '<span style="color:#cbd5e1;">Powered by Google Apps Script + SerpApi</span></div></td></tr></table></body></html>';

  GmailApp.sendEmail(RECIPIENT, subject, "Please open in HTML email client.", { htmlBody: html, name: SENDER_NAME });
}

function sendFallbackEmail() {
  var today = Utilities.formatDate(new Date(), "Asia/Kolkata", "EEEE, d MMMM yyyy");
  var subject = "Job Search Links — " + today;
  var rows = PROFILES.map(function(p, i) {
    var q = encodeURIComponent(p.query);
    return '<tr style="background:' + (i%2===0?'#fff':'#f8fafc') + ';">'
      + '<td style="padding:10px 12px;"><span style="font-size:11px;font-weight:700;color:' + p.color + ';background:' + p.bg + ';padding:3px 9px;border-radius:8px;">' + p.badge + '</span></td>'
      + '<td style="padding:10px 12px;font-size:13px;font-weight:700;color:#111827;">' + p.cat + '</td>'
      + '<td style="padding:10px 12px;font-size:13px;font-weight:700;color:' + p.color + ';">' + p.fit + '%</td>'
      + '<td style="padding:10px 12px;">'
      + '<a href="https://www.naukri.com/jobs?q=' + q + '&experience=0,2" style="font-size:12px;padding:5px 12px;background:#1e293b;color:#fff;border-radius:5px;text-decoration:none;margin-right:6px;">Naukri</a>'
      + '<a href="https://www.linkedin.com/jobs/search/?keywords=' + q + '&location=India&f_TPR=r86400&f_E=1%2C2" style="font-size:12px;padding:5px 12px;background:#0a66c2;color:#fff;border-radius:5px;text-decoration:none;">LinkedIn</a>'
      + '</td></tr>';
  }).join("");
  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif;">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;"><tr><td style="padding:32px 28px 28px;">'
    + '<div style="font-size:26px;font-weight:800;color:#f8fafc;">Job Search Links<br><span style="color:#f87171;">API credits used up — search manually today</span></div>'
    + '</td></tr></table>'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="max-width:700px;margin:0 auto;"><tr><td style="padding:22px 18px 32px;">'
    + '<div style="background:#fff;border-radius:12px;padding:22px;">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">'
    + '<thead><tr style="background:#f1f5f9;">'
    + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Priority</th>'
    + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Profile</th>'
    + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Your Fit</th>'
    + '<th style="padding:9px 12px;font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;text-align:left;border-bottom:2px solid #cbd5e1;">Search Now</th>'
    + '</tr></thead><tbody>' + rows + '</tbody></table></div></td></tr></table></body></html>';
  GmailApp.sendEmail(RECIPIENT, subject, "Please open in HTML email client.", { htmlBody: html, name: SENDER_NAME });
}

function labelAndForward() {
  Utilities.sleep(4000);
  try {
    var label = GmailApp.getUserLabelByName(LABEL_NAME);
    if (!label) label = GmailApp.createLabel(LABEL_NAME);
    var threads = GmailApp.search('from:me newer_than:1d subject:"Job Alert" OR subject:"Job Search Links"', 0, 5);
    threads.forEach(function(t) { t.addLabel(label); });
  } catch(e) { Logger.log("Label error: " + e.message); }
  try {
    var threads2 = GmailApp.search('from:me newer_than:1d subject:"Job Alert" OR subject:"Job Search Links"', 0, 1);
    if (threads2.length === 0) return;
    var msg = threads2[0].getMessages()[threads2[0].getMessages().length - 1];
    var fwd = '<div style="background:#eff6ff;border-left:4px solid #3b82f6;padding:12px 16px;margin-bottom:18px;border-radius:0 6px 6px 0;">'
            + '<strong style="color:#1e3a8a;">Forwarded by Job Alert System</strong><br>'
            + '<span style="font-size:12px;color:#1e40af;">Auto-forward | Original: ' + RECIPIENT + '</span>'
            + '</div><hr style="border:none;border-top:1px solid #dbeafe;margin:0 0 18px;">' + msg.getBody();
    GmailApp.sendEmail(FORWARD_TO, "Fwd: " + msg.getSubject(), msg.getPlainBody(), { htmlBody: fwd, name: SENDER_NAME, replyTo: RECIPIENT });
  } catch(e) { Logger.log("Forward error: " + e.message); }
}

function getOrCreateSheet() {
  var files = DriveApp.getFilesByName(SHEET_NAME);
  if (files.hasNext()) return SpreadsheetApp.open(files.next());
  return SpreadsheetApp.create(SHEET_NAME);
}

function setupSheetHeaders(sheet) {
  if (sheet.getRange(1,1).getValue() === "Date Received") return;
  var headers = ["Date Received","Profile","Priority","Role Title","Company","Location","Salary","Your Fit %","Selection %","Apply Link","Source","Status","Notes","Date Applied","Follow Up Date"];
  sheet.getRange(1,1,1,headers.length).setValues([headers]);
  var h = sheet.getRange(1,1,1,headers.length);
  h.setBackground("#0f172a"); h.setFontColor("#ffffff"); h.setFontWeight("bold"); h.setFontSize(11);
  var widths = [110,160,80,220,160,140,100,80,90,300,90,100,200,110,110];
  for (var i = 0; i < widths.length; i++) sheet.setColumnWidth(i+1, widths[i]);
  sheet.setFrozenRows(1);
}

function getStatusColor(s) {
  var c = {"New":"#dbeafe","Applied":"#ede9fe","Interview":"#fef3c7","Offer":"#dcfce7","Rejected":"#fee2e2","Skipped":"#f1f5f9"};
  return c[s] || "#ffffff";
}

function logJobsToSheet(results) {
  try {
    var ss = getOrCreateSheet(), sheet = ss.getSheets()[0];
    setupSheetHeaders(sheet);
    var today = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd/MM/yyyy");
    var existing = [], lastRow = sheet.getLastRow();
    if (lastRow > 1) sheet.getRange(2,4,lastRow-1,2).getValues().forEach(function(r){ existing.push((r[0]+r[1]).toLowerCase().replace(/[^a-z0-9]/g,"")); });
    var added = 0;
    PROFILES.forEach(function(prof) {
      (results[prof.cat]||[]).forEach(function(job) {
        var key = (job.title+job.company).toLowerCase().replace(/[^a-z0-9]/g,"");
        if (existing.indexOf(key) > -1) return;
        var row = [today,prof.cat,"P"+prof.p,job.title,job.company,job.loc,job.salary||"Not listed",prof.fit+"%",prof.chance+"%",job.link,job.src,"New","","",""];
        var nr = sheet.getLastRow()+1;
        sheet.getRange(nr,1,1,row.length).setValues([row]);
        var pc = prof.p===1?"#dcfce7":prof.p===2?"#dbeafe":"#fef3c7";
        sheet.getRange(nr,12).setBackground(getStatusColor("New")).setHorizontalAlignment("center");
        sheet.getRange(nr,3).setBackground(pc).setHorizontalAlignment("center");
        sheet.getRange(nr,10).setFormula('=HYPERLINK("'+job.link+'","Apply Now")').setFontColor("#1d4ed8");
        if (nr%2===0) { sheet.getRange(nr,1,1,15).setBackground("#f8fafc"); sheet.getRange(nr,12).setBackground(getStatusColor("New")); sheet.getRange(nr,3).setBackground(pc); }
        existing.push(key); added++;
      });
    });
    addStatusDropdown(sheet);
    Logger.log("Sheet updated: " + added + " jobs added.");
  } catch(e) { Logger.log("Sheet error: " + e.message); }
}

function addStatusDropdown(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(["New","Applied","Interview","Offer","Rejected","Skipped"],true).setAllowInvalid(false).build();
  sheet.getRange(2,12,lastRow-1,1).setDataValidation(rule);
}

function backfillAllPastJobs() {
  var ss = getOrCreateSheet(), sheet = ss.getSheets()[0];
  setupSheetHeaders(sheet);
  var threads = GmailApp.search('from:me subject:"Job Alert" OR subject:"Job Search Links"', 0, 100);
  var existing = [], lastRow = sheet.getLastRow(), totalAdded = 0;
  if (lastRow > 1) sheet.getRange(2,4,lastRow-1,2).getValues().forEach(function(r){ existing.push((r[0]+r[1]).toLowerCase().replace(/[^a-z0-9]/g,"")); });
  threads.forEach(function(thread) {
    var msg = thread.getMessages()[thread.getMessages().length-1];
    var date = Utilities.formatDate(msg.getDate(),"Asia/Kolkata","dd/MM/yyyy");
    extractJobsFromEmailHtml(msg.getBody(), date).forEach(function(job) {
      var key = (job.title+job.company).toLowerCase().replace(/[^a-z0-9]/g,"");
      if (existing.indexOf(key) > -1) return;
      var row = [job.date,job.profile||"Unknown",job.priority||"—",job.title,job.company,job.location||"India",job.salary||"Not listed",job.fit||"—",job.chance||"—",job.link||"",job.source||"—","New","","",""];
      var nr = sheet.getLastRow()+1;
      sheet.getRange(nr,1,1,row.length).setValues([row]);
      sheet.getRange(nr,12).setBackground("#dbeafe").setHorizontalAlignment("center");
      if (job.link) sheet.getRange(nr,10).setFormula('=HYPERLINK("'+job.link.replace(/"/g,"'")+'","Apply Now")').setFontColor("#1d4ed8");
      existing.push(key); totalAdded++;
    });
    Utilities.sleep(200);
  });
  addStatusDropdown(sheet);
  Logger.log("Backfill done: " + totalAdded + " jobs added. Sheet: " + ss.getUrl());
}

function extractJobsFromEmailHtml(html, date) {
  var jobs = [], seen = {}, match;
  var pat = /<a\s+href="([^"]+)"[^>]*>([^<]{5,80})<\/a>/gi;
  while ((match = pat.exec(html)) !== null) {
    var url = match[1], title = match[2].trim();
    if (url.indexOf("google.com")>-1 && url.indexOf("ibp=htl")===-1) continue;
    if (url.indexOf("gmail")>-1||url.indexOf("naukri.com/jobs?q=")>-1||url.indexOf("linkedin.com/jobs/search")>-1) continue;
    if (title.length<8||title.match(/^(Apply|Search|Naukri|LinkedIn|Indeed|View|Click|here)$/i)) continue;
    if (title.match(/^(FP&A|Controllership|Fixed Asset|MIS|Management|Month|Finance Ops|Audit|Budget|Accounts|General Ledger|Job Alert|Daily)/i)) continue;
    var key = title.toLowerCase().replace(/[^a-z0-9]/g,"");
    if (seen[key]) continue; seen[key] = true;
    var src = "—";
    if (url.indexOf("naukri")>-1) src="Naukri"; else if (url.indexOf("linkedin")>-1) src="LinkedIn";
    else if (url.indexOf("indeed")>-1) src="Indeed"; else if (url.indexOf("glassdoor")>-1) src="Glassdoor";
    jobs.push({date:date,title:title,company:"See link",location:"India",salary:"Not listed",link:url,source:src,fit:"—",chance:"—",profile:"Unknown",priority:"—"});
  }
  return jobs;
}

// ── UTILITY FUNCTIONS ─────────────────────────────────────────

function setupTrackerSheet() {
  var ss = getOrCreateSheet(), sheet = ss.getSheets()[0];
  setupSheetHeaders(sheet); addStatusDropdown(sheet);
  Logger.log("Sheet ready: " + ss.getUrl());
}

function openTrackerSheet() {
  var files = DriveApp.getFilesByName(SHEET_NAME);
  if (files.hasNext()) Logger.log("Sheet URL: " + SpreadsheetApp.open(files.next()).getUrl());
  else Logger.log("Sheet not found. Run setupTrackerSheet() first.");
}

function setupDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function(t){ ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("sendDailyJobAlert").timeBased().everyDays(1).atHour(TRIGGER_HR).inTimezone("Asia/Kolkata").create();
  Logger.log("Daily trigger set: " + TRIGGER_HR + ":00 AM IST.");
}

function createJobsLabel() {
  var l = GmailApp.getUserLabelByName(LABEL_NAME);
  if (!l) { GmailApp.createLabel(LABEL_NAME); Logger.log("Label created: " + LABEL_NAME); }
  else Logger.log("Label exists: " + LABEL_NAME);
}

function clearSeenMemory() {
  PropertiesService.getScriptProperties().deleteProperty("seen_jobs");
  Logger.log("Seen jobs memory cleared.");
}

function checkKeys() {
  var r1 = getCredits(KEY_PRIMARY), r2 = getCredits(KEY_BACKUP);
  Logger.log("Primary key: " + (r1>0 ? "WORKING ("+r1+" credits)" : "EXHAUSTED"));
  Logger.log("Backup key:  " + (r2>0 ? "WORKING ("+r2+" credits)" : "EXHAUSTED"));
}

function testSendNow() {
  Logger.log("=== TEST RUN ===");
  sendDailyJobAlert();
  Logger.log("=== DONE — check your inbox: " + RECIPIENT + " ===");
}ī
