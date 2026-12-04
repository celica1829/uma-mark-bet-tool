(() => {
  const STYLE_ID = "ngwe-netkeiba-mark-style";
  const MARK_CLASS = "ngwe-netkeiba-mark";
  const OVERLAY_ID = "ngwe-netkeiba-mark-input";
  const PLACE_BY_CODE = { "01": "札", "02": "函", "03": "福", "04": "新", "05": "東", "06": "中", "07": "名", "08": "京", "09": "阪", "10": "小" };

  function currentRace() {
    const raceId = new URL(location.href).searchParams.get("race_id") || "";
    if (!/^\d{12}$/.test(raceId)) return null;
    return { place: PLACE_BY_CODE[raceId.slice(4, 6)], race: String(Number(raceId.slice(10, 12))) };
  }

  function parseEntries(text) {
    const entries = [];
    for (const rawLine of String(text || "").replace(/\r/g, "").split("\n")) {
      const match = rawLine.trim().match(/^(.+?)\s+([◎○〇▲△★×危])\s+(\d+)\s+(.+)$/);
      if (!match) continue;
      const raceMatch = match[1].trim().match(/^(.+?)(\d+)$/);
      if (!raceMatch) continue;
      entries.push({ place: raceMatch[1].trim(), race: String(Number(raceMatch[2])), mark: match[2] === "○" ? "〇" : match[2], number: String(Number(match[3])), name: match[4].trim() });
    }
    return entries;
  }

  function normalizeName(text) {
    return String(text || "").replace(/[○◯]/g, "〇").replace(/\s+/g, "").replace(/[\u30A1-\u30F6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
  }

  function addStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `.${MARK_CLASS}{display:inline-flex;align-items:center;justify-content:center;width:1.8em;height:1.8em;margin-right:.35em;border-radius:50%;background:#176b43;color:#fff;font-weight:700;font-size:14px;line-height:1;vertical-align:middle}#${OVERLAY_ID}{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.55)}#${OVERLAY_ID} .ngwe-box{width:min(100%,560px);background:#fff;color:#222;border-radius:10px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-family:-apple-system,BlinkMacSystemFont,sans-serif}#${OVERLAY_ID} h2{margin:0 0 8px;font-size:17px}#${OVERLAY_ID} p{margin:0 0 10px;color:#555;font-size:13px;line-height:1.45}#${OVERLAY_ID} textarea{width:100%;min-height:190px;box-sizing:border-box;padding:10px;font-size:16px;border:1px solid #aaa;border-radius:6px}#${OVERLAY_ID} .ngwe-actions{display:flex;gap:8px;margin-top:10px}#${OVERLAY_ID} button{flex:1;padding:11px;border:0;border-radius:6px;background:#176b43;color:#fff;font-weight:700;font-size:15px}#${OVERLAY_ID} button.ngwe-cancel{background:#666}`;
    document.head.appendChild(style);
  }

  async function waitForMarkMenus(root, timeoutMs = 10000) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const rows = Array.from(root.querySelectorAll("tr.HorseList, tr[class*='HorseList']")).filter((row) => row.querySelector("td.Horse_Select, td.CheckMark"));
      if (rows.length > 0 && Array.from(rows).every((row) => { const select = row.querySelector("select[id^='mark_']"); const menuItems = select?.parentElement?.querySelectorAll(".tzSelect .dropDown li"); return select && menuItems?.length === select.options.length; })) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }

  async function ensureFrameMarkMode(frame, timeoutMs = 20000) {
    const startedAt = Date.now(); let modeToggleClicked = false;
    while (Date.now() - startedAt < timeoutMs) {
      const root = frame.contentDocument;
      if (!root) { await new Promise((resolve) => setTimeout(resolve, 250)); continue; }
      const rows = Array.from(root.querySelectorAll("tr.HorseList, tr[class*='HorseList']")).filter((row) => row.querySelector("td.Horse_Select, td.CheckMark"));
      const menusReady = rows.length > 0 && Array.from(rows).every((row) => { const select = row.querySelector("select[id^='mark_']"); const menuItems = select?.parentElement?.querySelectorAll(".tzSelect .dropDown li"); return select && menuItems?.length === select.options.length; });
      if (menusReady) return true;
      const checkboxMode = root.querySelector(".HorseCheck_Select"); const modeButton = root.querySelector(".Shutuba_Table_Btn01");
      if (!modeToggleClicked && checkboxMode && modeButton) { modeToggleClicked = true; modeButton.click(); }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }

  function clickMarkAndWaitForSave(choice, root, timeoutMs = 10000) {
    const win = root.defaultView;
    const originalCartAdd = win && win.cart_add_item;
    if (typeof originalCartAdd !== "function") return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      let timer;
      const finish = (saved) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        win.cart_add_item = originalCartAdd;
        resolve(saved);
      };
      timer = setTimeout(() => finish(false), timeoutMs);
      win.cart_add_item = function (group, itemId, itemValue, itemPrice, clientData, callback, callbackError) {
        return originalCartAdd.call(this, group, itemId, itemValue, itemPrice, clientData,
          function (data) {
            try {
              if (typeof callback === "function") callback(data);
            } finally {
              finish(true);
            }
          },
          function (error) {
            try {
              if (typeof callbackError === "function") callbackError(error);
            } finally {
              finish(false);
            }
          }
        );
      };
      choice.click();
    });
  }

  async function applyMarks(entries, race, root = document) {
    const menusReady = await waitForMarkMenus(root);
    root.querySelectorAll(`.${MARK_CLASS}`).forEach((node) => node.remove());
    const targets = entries.filter((entry) => entry.place === race.place && entry.race === race.race);
    let applied = 0;
    const missingHorses = [];
    const missingMarkCells = [];
    if (!menusReady) return { applied, expected: targets.length, missingHorses, missingMarkCells: targets.map((target) => target.name) };
    for (const target of targets) {
      const horseNode = Array.from(root.querySelectorAll("a, .HorseName, [class*='HorseName']")).find((node) => normalizeName(node.textContent) === normalizeName(target.name));
      const numberNode = Array.from(root.querySelectorAll("[class*='Umaban']")).find((node) => String(node.textContent).trim() === target.number);
      const row = horseNode?.closest("tr, .HorseList, [class*='HorseList']") || numberNode?.closest("tr, .HorseList, [class*='HorseList']");
      if (!row) {
        missingHorses.push(target.name);
        continue;
      }

      const markCell = row.querySelector("td.CheckMark, .CheckMark, td.Horse_Select, .Horse_Select");
      if (!markCell) {
        missingMarkCells.push(target.name);
        continue;
      }
      const select = markCell.querySelector("select");
      const option = select && Array.from(select.options).find((item) => normalizeName(item.dataset.htmlText || item.textContent) === normalizeName(target.mark));
      const choice = option && markCell.querySelectorAll(".tzSelect .dropDown li")[option.index];
      if (!choice || !option) { missingMarkCells.push(target.name); continue; }
      const saved = await clickMarkAndWaitForSave(choice, root);
      if (saved && select.value === option.value) applied += 1;
      else missingMarkCells.push(target.name);
    }
    return { applied, expected: targets.length, missingHorses, missingMarkCells };
  }

  async function discoverRaceUrls(raceId) { const ymd = /^\d{12}$/.test(raceId) ? raceId.slice(0, 8) : ""; if (!ymd) return new Map(); const listUrl = location.hostname.startsWith("race.sp.") ? `${location.origin}/?pid=race_list&kaisai_date=${ymd}` : `${location.origin}/top/race_list.html?kaisai_date=${ymd}`; const response = await fetch(listUrl, { credentials: "include" }); if (!response.ok) return new Map(); const page = new DOMParser().parseFromString(await response.text(), "text/html"); const urls = new Map(); for (const link of page.querySelectorAll('a[href*="race_id="]')) { const linkedRaceId = new URL(link.href, location.href).searchParams.get("race_id") || ""; if (!/^\d{12}$/.test(linkedRaceId)) continue; const place = PLACE_BY_CODE[linkedRaceId.slice(4, 6)]; const raceNumber = String(Number(linkedRaceId.slice(10, 12))); if (place) urls.set(`${place}_${raceNumber}`, `${location.origin}/race/shutuba.html?race_id=${linkedRaceId}`); } return urls; }
  function loadRaceDocument(url) { return new Promise((resolve, reject) => { const frame = document.createElement("iframe"); frame.style.cssText = "position:fixed;width:1px;height:1px;left:-10px;top:-10px;opacity:0;pointer-events:none;"; frame.onload = () => resolve({ frame, doc: frame.contentDocument }); frame.onerror = () => reject(new Error(url)); frame.src = url; document.body.appendChild(frame); }); }
  async function applyAllRaces(entries, race, raceId) {
    const results = []; const raceUrls = await discoverRaceUrls(raceId); const groups = new Map();
    for (const entry of entries) { const key = `${entry.place}_${entry.race}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(entry); }
    for (const [key, targets] of groups) { const [groupPlace, raceNumber] = key.split('_'); const url = raceUrls.get(key) || (groupPlace === race.place ? `${location.origin}/race/shutuba.html?race_id=${raceId.slice(0, 10)}${String(raceNumber).padStart(2, '0')}` : ''); if (!url) { results.push(`${groupPlace}${raceNumber}R: race_id取得失敗`); continue; } let frameInfo; try { frameInfo = await loadRaceDocument(url); const markModeReady = await ensureFrameMarkMode(frameInfo.frame); if (!markModeReady) { results.push(`${groupPlace}${raceNumber}R: 印モード準備失敗`); frameInfo.frame.remove(); continue; } const result = await applyMarks(targets, { place: groupPlace, race: raceNumber }, frameInfo.frame.contentDocument); await new Promise((resolve) => setTimeout(resolve, 500)); const failures = [...result.missingHorses, ...result.missingMarkCells]; const detail = failures.length ? ` (${failures.join('、')})` : ''; results.push(`${groupPlace}${raceNumber}R: ${result.applied}/${result.expected}${detail}`); frameInfo.frame.remove(); } catch (_e) { results.push(`${groupPlace}${raceNumber}R: 読み込み失敗`); frameInfo?.frame.remove(); } }
    return results;
  }

  function showInput(race) {
    addStyle();
    document.getElementById(OVERLAY_ID)?.remove();
    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.innerHTML = `<div class="ngwe-box"><h2>${race.place}${race.race}R に印を反映</h2><p>印データを貼り付けてください。入力された${race.place}の全対象レースへ一括反映します。</p><textarea placeholder="中12 △ 1 コスモコンフェルマ\n阪1 ▲ 4 ウンディーネ"></textarea><div class="ngwe-actions"><button class="ngwe-cancel" type="button">閉じる</button><button type="button">全レースへ反映</button></div></div>`;
    document.body.appendChild(overlay);
    const textarea = overlay.querySelector("textarea");
    textarea.focus();
    overlay.querySelector(".ngwe-cancel").addEventListener("click", () => overlay.remove());
    overlay.querySelector("button:not(.ngwe-cancel)").addEventListener("click", async () => {
      const entries = parseEntries(textarea.value); const raceId = new URL(location.href).searchParams.get("race_id"); const batchResults = await applyAllRaces(entries, race, raceId);
      overlay.remove();
      alert(`対象レースへの反映が完了しました。\n${batchResults.join("\n")}`);
      if (entries.length > 0) { document.cookie = "mark_mode=mark; path=/; max-age=31536000; domain=.netkeiba.com;"; location.reload(); }
    });
  }

  function finishShortcut(result) {
    if (typeof completion !== "function") return;
    try {
      completion(result);
    } catch (_error) {
      // ショートカットのランタイムがコールバック呼び出しに失敗してもスクリプト自体は落とさない
    }
  }

  try {
    const race = currentRace();
    if (!race?.place) {
      alert("netkeibaの出馬表または結果ページで実行してください。");
    } else {
      showInput(race);
    }
  } catch (error) {
    alert(`印反映スクリプトでエラーが発生しました: ${error.message || error}`);
  } finally {
    finishShortcut("印反映スクリプトを終了しました");
  }
})();