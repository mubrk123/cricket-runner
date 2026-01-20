#!/usr/bin/env node

/**
 * Minimal external cron runner for cricket live refresh.
 * Env:
 *  - CRON_URL     (defaults to ${SUPABASE_URL}/functions/v1/cricket-engine?mode=live)
 *  - CRON_SECRET  (required)
 *  - INTERVAL_MS  (defaults to 4000 for ~4s cadence)
 *  - LOCK_RETRY_MS (optional; defaults to 500. Retry once if locked/429)
 */

const base = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const CRON_URL =
  process.env.CRON_URL ||
  (base ? `${base}/functions/v1/cricket-engine?mode=live` : "");
const CRON_SECRET = process.env.CRON_SECRET || "";
const INTERVAL_MS = Number(process.env.INTERVAL_MS || "4000");
const LOCK_RETRY_MS = Number(process.env.LOCK_RETRY_MS || "500");

if (!CRON_URL) {
  console.error("[live-cron] Missing CRON_URL (or SUPABASE_URL)");
  process.exit(1);
}
if (!CRON_SECRET) {
  console.error("[live-cron] Missing CRON_SECRET");
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tickOnce(alreadyRetried = false) {
  const started = Date.now();
  try {
    const res = await fetch(CRON_URL, {
      method: "GET",
      headers: { "x-cron-secret": CRON_SECRET },
    });

    const elapsed = Date.now() - started;
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      // leave undefined on parse error
    }
    const data = json?.data || json;
    const skipped = !!data?.skipped || data?.reason === "locked";

    if ((res.status === 429 || skipped) && !alreadyRetried && LOCK_RETRY_MS > 0) {
      await sleep(LOCK_RETRY_MS);
      return tickOnce(true);
    }

    if (!res.ok) {
      console.error(`[live-cron] ${res.status} ${res.statusText} body=${text}`);
      return;
    }

    const processed = data?.processed ?? "n/a";
    const reason = data?.reason ? ` reason=${data.reason}` : "";
    const skippedText = skipped ? " skipped" : "";
    console.log(`[live-cron] ok processed=${processed}${skippedText}${reason} in ${elapsed}ms`);
  } catch (err) {
    console.error("[live-cron] error", err);
  }
}

(async () => {
  await tickOnce();
  setInterval(tickOnce, INTERVAL_MS);
})();
