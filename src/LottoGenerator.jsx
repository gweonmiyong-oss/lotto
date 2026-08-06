import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Dices,
  Sparkles,
  History,
  BarChart3,
  X,
  Check,
  RotateCcw,
  Info,
  Trash2,
  RefreshCw,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
} from "recharts";

/*
  이 파일은 배포 환경(Vercel 등)에서 /api/lotto-range 서버리스 함수와 함께
  동작하도록 만든 실서비스용 버전입니다. 로컬 미리보기(아티팩트)에는 백엔드가
  없기 때문에 이 파일 자체는 미리보기에서 실행되지 않으며, 실제 프로젝트에
  api/lotto-range.js, api/lotto.js와 함께 배치한 뒤 `vercel dev` 또는 배포로
  확인하는 용도입니다.
*/

const TOTAL = 45;
const PICK = 6;
const STATS_ENDPOINT = "/api/lotto-range?count=30";

function ballPalette(n) {
  if (n <= 10) return { from: "#F5C518", to: "#C9971C", text: "#231A00" };
  if (n <= 20) return { from: "#3E8EDE", to: "#1F5BA8", text: "#FFFFFF" };
  if (n <= 30) return { from: "#E6434F", to: "#B01F2C", text: "#FFFFFF" };
  if (n <= 40) return { from: "#8B8FA3", to: "#5A5E70", text: "#FFFFFF" };
  return { from: "#3FAE5C", to: "#237A3B", text: "#FFFFFF" };
}

function shuffledPool(exclude, include) {
  const pool = [];
  for (let i = 1; i <= TOTAL; i++) if (!exclude.has(i) && !include.has(i)) pool.push(i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function generateOneSet(exclude, include) {
  const forced = [...include];
  const need = PICK - forced.length;
  const pool = shuffledPool(exclude, include);
  return [...forced, ...pool.slice(0, Math.max(need, 0))].sort((a, b) => a - b);
}

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 실시간 데이터를 가져오지 못했을 때 쓰는 폴백용 샘플 데이터
function generateSampleDraws(count) {
  const rand = mulberry32(20260806);
  const draws = [];
  for (let r = 1; r <= count; r++) {
    const set = new Set();
    while (set.size < PICK) set.add(1 + Math.floor(rand() * TOTAL));
    draws.push({ round: r, numbers: [...set].sort((a, b) => a - b) });
  }
  return draws;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function Ball({ finalValue, delay = 0, size = 52 }) {
  const [display, setDisplay] = useState(finalValue);
  const [settled, setSettled] = useState(prefersReducedMotion());
  const intervalRef = useRef(null);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setDisplay(finalValue);
      setSettled(true);
      return;
    }
    setSettled(false);
    let ticks = 0;
    const maxTicks = 10 + Math.floor(delay / 40);
    intervalRef.current = setInterval(() => {
      ticks += 1;
      setDisplay(1 + Math.floor(Math.random() * TOTAL));
      if (ticks >= maxTicks) {
        clearInterval(intervalRef.current);
        setDisplay(finalValue);
        setSettled(true);
      }
    }, 45);
    return () => clearInterval(intervalRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalValue]);

  const palette = ballPalette(settled ? finalValue : display);
  return (
    <div
      className={`lg-ball ${settled ? "lg-ball-settled" : "lg-ball-spin"}`}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 28%, #ffffff55, ${palette.from} 42%, ${palette.to} 100%)`,
        color: palette.text,
        fontSize: size * 0.4,
        animationDelay: `${delay}ms`,
      }}
    >
      {display}
    </div>
  );
}

function NumberPickerGrid({ exclude, include, onToggle }) {
  const cells = [];
  for (let n = 1; n <= TOTAL; n++) {
    const isExcluded = exclude.has(n);
    const isIncluded = include.has(n);
    cells.push(
      <button
        key={n}
        type="button"
        className={`lg-pick-cell ${isExcluded ? "lg-pick-ex" : ""} ${isIncluded ? "lg-pick-in" : ""}`}
        onClick={() => onToggle(n)}
        aria-label={`번호 ${n}, ${isIncluded ? "필수 포함" : isExcluded ? "제외됨" : "선택 안 함"}`}
      >
        {n}
        {isIncluded && <Check size={11} className="lg-pick-icon" />}
        {isExcluded && <X size={11} className="lg-pick-icon" />}
      </button>
    );
  }
  return <div className="lg-pick-grid">{cells}</div>;
}

/* ============================================================
   통계 패널 — 실시간 데이터 fetch + 실패 시 샘플로 폴백
   ============================================================ */
function StatsPanel() {
  const [draws, setDraws] = useState([]);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState("loading"); // 'live' | 'sample' | 'loading'
  const [meta, setMeta] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setSource("loading");
    try {
      const res = await fetch(STATS_ENDPOINT);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json.draws || json.draws.length === 0) throw new Error("empty");
      setDraws(json.draws);
      setMeta(json);
      setSource("live");
    } catch (e) {
      setDraws(generateSampleDraws(30));
      setMeta(null);
      setSource("sample");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="lg-card" style={{ textAlign: "center", padding: "40px 16px", color: "#9C93A8" }}>
        실제 당첨번호 데이터를 불러오는 중...
      </div>
    );
  }

  const freq = new Array(TOTAL + 1).fill(0);
  draws.forEach((d) => d.numbers.forEach((n) => (freq[n] += 1)));
  const freqData = [];
  for (let n = 1; n <= TOTAL; n++) freqData.push({ n, count: freq[n] });

  const sortedByFreq = [...freqData].sort((a, b) => b.count - a.count);
  const top10 = sortedByFreq.slice(0, 10);
  const bottom10 = [...sortedByFreq].sort((a, b) => a.count - b.count).slice(0, 10);

  let oddCount = 0;
  let evenCount = 0;
  const sumBuckets = { "21~90": 0, "91~130": 0, "131~170": 0, "171~210": 0, "211~255": 0 };
  draws.forEach((d) => {
    const sum = d.numbers.reduce((a, b) => a + b, 0);
    d.numbers.forEach((n) => (n % 2 === 0 ? evenCount++ : oddCount++));
    if (sum <= 90) sumBuckets["21~90"]++;
    else if (sum <= 130) sumBuckets["91~130"]++;
    else if (sum <= 170) sumBuckets["131~170"]++;
    else if (sum <= 210) sumBuckets["171~210"]++;
    else sumBuckets["211~255"]++;
  });
  const sumData = Object.entries(sumBuckets).map(([range, count]) => ({ range, count }));
  const oddPct = Math.round((oddCount / (oddCount + evenCount)) * 100) || 0;
  const evenPct = 100 - oddPct;

  return (
    <div className="lg-stats">
      <div className={`lg-note ${source === "live" ? "lg-note-live" : ""}`}>
        <Info size={15} />
        <span>
          {source === "live" ? (
            <>
              동행복권 실제 데이터 기준입니다. 최근 {draws.length}회차
              {meta?.latestRoundEstimate ? ` (최신 추정 ${meta.latestRoundEstimate}회차 포함)` : ""}를 집계했습니다.
            </>
          ) : (
            <>실시간 데이터 연동에 실패해 샘플 {draws.length}회차 데모 데이터로 표시 중입니다. /api/lotto-range 배포 상태를 확인해 주세요.</>
          )}
        </span>
        <button className="lg-refresh-btn" onClick={load} aria-label="새로고침">
          <RefreshCw size={14} />
        </button>
      </div>

      <section className="lg-card">
        <h3 className="lg-card-title">번호별 출현 빈도 (1~45)</h3>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={freqData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <XAxis dataKey="n" interval={3} tick={{ fill: "#9C93A8", fontSize: 10 }} axisLine={{ stroke: "#2C2B3B" }} tickLine={false} />
            <YAxis tick={{ fill: "#9C93A8", fontSize: 10 }} axisLine={false} tickLine={false} width={26} />
            <Tooltip
              contentStyle={{ background: "#161426", border: "1px solid #F5C51844", borderRadius: 10, fontSize: 12 }}
              labelStyle={{ color: "#F5C518" }}
              itemStyle={{ color: "#F4E9D8" }}
              formatter={(v) => [`${v}회`, "출현"]}
              labelFormatter={(l) => `번호 ${l}`}
            />
            <Bar dataKey="count" radius={[4, 4, 0, 0]}>
              {freqData.map((d) => (
                <Cell key={d.n} fill={ballPalette(d.n).from} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>

      <div className="lg-grid-2">
        <section className="lg-card">
          <h3 className="lg-card-title">최다 출현 TOP 10</h3>
          <div className="lg-top-list">
            {top10.map((d) => (
              <div key={d.n} className="lg-top-row">
                <Ball finalValue={d.n} size={30} />
                <div className="lg-bar-track">
                  <div className="lg-bar-fill lg-bar-hot" style={{ width: `${(d.count / (top10[0].count || 1)) * 100}%` }} />
                </div>
                <span className="lg-top-count">{d.count}회</span>
              </div>
            ))}
          </div>
        </section>
        <section className="lg-card">
          <h3 className="lg-card-title">최소 출현 TOP 10</h3>
          <div className="lg-top-list">
            {bottom10.map((d) => (
              <div key={d.n} className="lg-top-row">
                <Ball finalValue={d.n} size={30} />
                <div className="lg-bar-track">
                  <div className="lg-bar-fill lg-bar-cold" style={{ width: `${Math.max((d.count / (top10[0].count || 1)) * 100, 6)}%` }} />
                </div>
                <span className="lg-top-count">{d.count}회</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="lg-grid-2">
        <section className="lg-card">
          <h3 className="lg-card-title">홀짝 비율</h3>
          <div className="lg-oddeven-bar">
            <div className="lg-oddeven-odd" style={{ width: `${oddPct}%` }}>홀 {oddPct}%</div>
            <div className="lg-oddeven-even" style={{ width: `${evenPct}%` }}>짝 {evenPct}%</div>
          </div>
        </section>
        <section className="lg-card">
          <h3 className="lg-card-title">번호 합계 분포</h3>
          <ResponsiveContainer width="100%" height={130}>
            <BarChart data={sumData} margin={{ top: 8, right: 8, left: -28, bottom: 0 }}>
              <XAxis dataKey="range" tick={{ fill: "#9C93A8", fontSize: 9 }} axisLine={{ stroke: "#2C2B3B" }} tickLine={false} />
              <YAxis tick={{ fill: "#9C93A8", fontSize: 10 }} axisLine={false} tickLine={false} width={22} />
              <Tooltip
                contentStyle={{ background: "#161426", border: "1px solid #F5C51844", borderRadius: 10, fontSize: 12 }}
                labelStyle={{ color: "#F5C518" }}
                itemStyle={{ color: "#F4E9D8" }}
                formatter={(v) => [`${v}회`, "빈도"]}
              />
              <Bar dataKey="count" fill="#E6434F" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      </div>
    </div>
  );
}

/* ============================================================
   메인 앱 (생성 탭 로직은 기존과 동일)
   ============================================================ */
export default function LottoGenerator() {
  const [tab, setTab] = useState("generate");
  const [numSets, setNumSets] = useState(1);
  const [exclude, setExclude] = useState(new Set());
  const [include, setInclude] = useState(new Set());
  const [results, setResults] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [history, setHistory] = useState([]);
  const [warning, setWarning] = useState("");
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        if (window.storage) {
          const res = await window.storage.get("lotto-history");
          if (res && res.value) setHistory(JSON.parse(res.value));
        }
      } catch (e) {
        /* 기록 없음 */
      } finally {
        setStorageReady(true);
      }
    })();
  }, []);

  const saveHistory = useCallback(async (next) => {
    setHistory(next);
    try {
      if (window.storage) await window.storage.set("lotto-history", JSON.stringify(next.slice(0, 30)));
    } catch (e) {
      /* 저장 실패해도 화면 유지 */
    }
  }, []);

  function togglePick(n) {
    setExclude((prevEx) => {
      const nextEx = new Set(prevEx);
      setInclude((prevIn) => {
        const nextIn = new Set(prevIn);
        if (nextIn.has(n)) {
          nextIn.delete(n);
          nextEx.add(n);
        } else if (nextEx.has(n)) {
          nextEx.delete(n);
        } else {
          nextIn.add(n);
        }
        return nextIn;
      });
      return nextEx;
    });
  }

  function resetPicks() {
    setExclude(new Set());
    setInclude(new Set());
    setWarning("");
  }

  function handleGenerate() {
    if (include.size > PICK) {
      setWarning(`필수 포함 번호는 최대 ${PICK}개까지 선택할 수 있어요.`);
      return;
    }
    if (TOTAL - exclude.size - include.size < PICK - include.size) {
      setWarning("제외한 번호가 너무 많아 번호를 만들 수 없어요.");
      return;
    }
    setWarning("");
    setGenerating(true);
    const sets = Array.from({ length: numSets }, () => generateOneSet(exclude, include));
    setResults(sets);

    const settleTime = prefersReducedMotion() ? 0 : 900 + numSets * 100;
    setTimeout(async () => {
      setGenerating(false);
      const entry = {
        id: `${Date.now()}`,
        time: new Date().toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
        sets,
      };
      await saveHistory([entry, ...history]);
    }, settleTime);
  }

  async function clearHistory() {
    await saveHistory([]);
  }

  return (
    <div className="lg-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Noto+Sans+KR:wght@400;500;700;900&display=swap');
        .lg-root { --bg:#0A0913;--bg-elev:#14121F;--bg-elev-2:#1B1830;--gold:#F5C518;--gold-deep:#C9971C;--red:#E6434F;--line:#2C2840;--cream:#F4E9D8;--muted:#9C93A8;
          font-family:'Noto Sans KR',sans-serif; background:radial-gradient(ellipse 80% 50% at 50% -10%,#3a2a5344 0%,transparent 60%),var(--bg);
          color:var(--cream); min-height:100%; padding:20px 14px 40px; box-sizing:border-box; }
        .lg-root * { box-sizing:border-box; }
        .lg-root button { font-family:inherit; cursor:pointer; }
        .lg-root button:focus-visible { outline:2px solid var(--gold); outline-offset:2px; }
        .lg-header { text-align:center; margin-bottom:22px; }
        .lg-eyebrow { display:inline-flex; align-items:center; gap:6px; font-size:12px; letter-spacing:.14em; color:var(--gold); font-weight:700; text-transform:uppercase; }
        .lg-title { font-family:'Fredoka','Noto Sans KR',sans-serif; font-weight:700; font-size:clamp(28px,6vw,42px); margin:6px 0 4px;
          background:linear-gradient(180deg,#FFF5D6 0%,var(--gold) 55%,var(--gold-deep) 100%); -webkit-background-clip:text; background-clip:text; color:transparent; }
        .lg-sub { color:var(--muted); font-size:13.5px; }
        .lg-tabs { display:flex; gap:6px; max-width:360px; margin:18px auto 0; background:var(--bg-elev); border:1px solid var(--line); border-radius:14px; padding:4px; }
        .lg-tab { flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border:none; border-radius:10px; background:transparent; color:var(--muted); font-size:13.5px; font-weight:700; transition:background .2s,color .2s; }
        .lg-tab.active { background:linear-gradient(135deg,var(--gold) 0%,var(--gold-deep) 100%); color:#201700; }
        .lg-panel { max-width:680px; margin:22px auto 0; display:flex; flex-direction:column; gap:18px; }
        .lg-card { background:var(--bg-elev); border:1px solid var(--line); border-radius:16px; padding:16px; }
        .lg-card-title { font-size:13.5px; font-weight:700; color:var(--gold); margin:0 0 10px; letter-spacing:.02em; }
        .lg-controls-row { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
        .lg-sets-select { display:flex; gap:6px; }
        .lg-sets-btn { width:34px; height:34px; border-radius:9px; border:1px solid var(--line); background:var(--bg-elev-2); color:var(--cream); font-weight:700; font-size:13px; transition:transform .15s,background .15s,border-color .15s; }
        .lg-sets-btn.active { background:linear-gradient(135deg,var(--gold) 0%,var(--gold-deep) 100%); color:#201700; border-color:var(--gold); transform:translateY(-2px); }
        .lg-reset-btn { display:flex; align-items:center; gap:5px; background:transparent; border:1px solid var(--line); color:var(--muted); font-size:12px; padding:7px 11px; border-radius:9px; }
        .lg-reset-btn:hover { color:var(--cream); border-color:var(--muted); }
        .lg-pick-grid { display:grid; grid-template-columns:repeat(9,1fr); gap:6px; margin-top:12px; }
        .lg-pick-cell { position:relative; aspect-ratio:1; border-radius:9px; border:1px solid var(--line); background:var(--bg-elev-2); color:var(--muted); font-size:12px; font-weight:700; display:flex; align-items:center; justify-content:center; transition:transform .12s,border-color .12s,color .12s; }
        .lg-pick-cell:hover { transform:translateY(-1px); border-color:var(--muted); }
        .lg-pick-cell.lg-pick-in { background:linear-gradient(135deg,var(--gold) 0%,var(--gold-deep) 100%); color:#201700; border-color:var(--gold); }
        .lg-pick-cell.lg-pick-ex { background:#2A1420; color:var(--red); border-color:var(--red); opacity:.85; }
        .lg-pick-icon { position:absolute; top:-4px; right:-4px; }
        .lg-legend { display:flex; gap:16px; margin-top:10px; font-size:11.5px; color:var(--muted); }
        .lg-legend span { display:inline-flex; align-items:center; gap:5px; }
        .lg-dot { width:9px; height:9px; border-radius:3px; display:inline-block; }
        .lg-warning { background:#2A1420; border:1px solid var(--red); color:#FFC9CF; padding:10px 12px; border-radius:10px; font-size:12.5px; }
        .lg-generate-btn { width:100%; padding:16px; border:none; border-radius:14px; background:linear-gradient(135deg,var(--gold) 0%,var(--red) 130%); color:#1A0900; font-weight:700; font-size:16px; display:flex; align-items:center; justify-content:center; gap:8px; box-shadow:0 8px 24px -8px #E6434F66; transition:transform .15s,box-shadow .15s; }
        .lg-generate-btn:hover { transform:translateY(-2px); box-shadow:0 12px 28px -8px #E6434F88; }
        .lg-generate-btn:disabled { opacity:.7; transform:none; cursor:default; }
        .lg-results { display:flex; flex-direction:column; gap:12px; }
        .lg-result-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; background:var(--bg-elev-2); border:1px solid var(--line); border-radius:14px; padding:12px 14px; }
        .lg-result-idx { font-family:'Fredoka',sans-serif; font-weight:600; color:var(--gold); font-size:12px; min-width:44px; }
        .lg-balls-line { display:flex; gap:8px; flex-wrap:wrap; }
        .lg-ball { border-radius:50%; display:flex; align-items:center; justify-content:center; font-family:'Fredoka',sans-serif; font-weight:600; box-shadow:inset 0 -4px 6px rgba(0,0,0,.25),0 4px 10px rgba(0,0,0,.35); flex-shrink:0; }
        .lg-ball-spin { animation:lg-spin-pop .09s linear infinite alternate; }
        .lg-ball-settled { animation:lg-settle .38s cubic-bezier(.34,1.56,.64,1); }
        @keyframes lg-spin-pop { from{transform:scale(1);} to{transform:scale(1.05) rotate(4deg);} }
        @keyframes lg-settle { 0%{transform:scale(.4);opacity:0;} 60%{transform:scale(1.14);opacity:1;} 100%{transform:scale(1);} }
        @media (prefers-reduced-motion: reduce) { .lg-ball-spin,.lg-ball-settled{animation:none;} }
        .lg-history-empty { color:var(--muted); font-size:13px; text-align:center; padding:18px 0; }
        .lg-history-row { display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); flex-wrap:wrap; }
        .lg-history-row:last-child { border-bottom:none; }
        .lg-history-time { font-size:11px; color:var(--muted); min-width:78px; }
        .lg-history-balls { display:flex; gap:6px; flex-wrap:wrap; }
        .lg-clear-btn { margin-top:8px; display:flex; align-items:center; gap:6px; background:transparent; border:1px solid var(--line); color:var(--muted); font-size:12px; padding:7px 12px; border-radius:9px; margin-left:auto; }
        .lg-clear-btn:hover { color:var(--red); border-color:var(--red); }
        .lg-hist-header { display:flex; align-items:center; justify-content:space-between; }
        .lg-stats { display:flex; flex-direction:column; gap:14px; }
        .lg-note { display:flex; gap:8px; align-items:center; background:#1B1830; border:1px solid var(--line); color:var(--muted); font-size:12px; line-height:1.5; padding:10px 12px; border-radius:12px; }
        .lg-note svg { flex-shrink:0; color:var(--gold); }
        .lg-note-live { border-color:#3FAE5C55; }
        .lg-note span { flex:1; }
        .lg-refresh-btn { background:transparent; border:1px solid var(--line); color:var(--muted); border-radius:8px; padding:6px; display:flex; }
        .lg-refresh-btn:hover { color:var(--gold); border-color:var(--gold); }
        .lg-grid-2 { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
        @media (max-width:560px) { .lg-grid-2{grid-template-columns:1fr;} }
        .lg-top-list { display:flex; flex-direction:column; gap:8px; }
        .lg-top-row { display:flex; align-items:center; gap:8px; }
        .lg-bar-track { flex:1; height:8px; border-radius:4px; background:var(--bg-elev-2); overflow:hidden; }
        .lg-bar-fill { height:100%; border-radius:4px; }
        .lg-bar-hot { background:linear-gradient(90deg,var(--gold-deep),var(--gold)); }
        .lg-bar-cold { background:linear-gradient(90deg,#3E8EDE,#1F5BA8); }
        .lg-top-count { font-size:11px; color:var(--muted); min-width:34px; text-align:right; }
        .lg-oddeven-bar { display:flex; height:40px; border-radius:10px; overflow:hidden; font-size:12.5px; font-weight:700; }
        .lg-oddeven-odd,.lg-oddeven-even { display:flex; align-items:center; justify-content:center; }
        .lg-oddeven-odd { background:linear-gradient(135deg,var(--gold),var(--gold-deep)); color:#201700; }
        .lg-oddeven-even { background:linear-gradient(135deg,#3E8EDE,#1F5BA8); color:#fff; }
      `}</style>

      <header className="lg-header">
        <span className="lg-eyebrow"><Sparkles size={13} /> LUCKY 6/45</span>
        <h1 className="lg-title">로또 번호 생성기</h1>
        <p className="lg-sub">행운의 번호를 뽑고, 기록하고, 통계로 확인해보세요</p>
      </header>

      <div className="lg-tabs">
        <button className={`lg-tab ${tab === "generate" ? "active" : ""}`} onClick={() => setTab("generate")}>
          <Dices size={15} /> 생성
        </button>
        <button className={`lg-tab ${tab === "stats" ? "active" : ""}`} onClick={() => setTab("stats")}>
          <BarChart3 size={15} /> 통계
        </button>
      </div>

      <div className="lg-panel">
        {tab === "generate" && (
          <>
            <section className="lg-card">
              <div className="lg-controls-row">
                <div>
                  <h3 className="lg-card-title" style={{ marginBottom: 8 }}>게임 수</h3>
                  <div className="lg-sets-select">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} className={`lg-sets-btn ${numSets === n ? "active" : ""}`} onClick={() => setNumSets(n)}>{n}</button>
                    ))}
                  </div>
                </div>
                <button className="lg-reset-btn" onClick={resetPicks}><RotateCcw size={13} /> 선택 초기화</button>
              </div>

              <h3 className="lg-card-title" style={{ marginTop: 16 }}>번호 선택 (선택 안 함 → 필수 포함 → 제외)</h3>
              <NumberPickerGrid exclude={exclude} include={include} onToggle={togglePick} />
              <div className="lg-legend">
                <span><span className="lg-dot" style={{ background: "linear-gradient(135deg,#F5C518,#C9971C)" }} /> 필수 포함 ({include.size})</span>
                <span><span className="lg-dot" style={{ background: "#E6434F" }} /> 제외 ({exclude.size})</span>
              </div>

              {warning && <div className="lg-warning" style={{ marginTop: 12 }}>{warning}</div>}

              <button className="lg-generate-btn" style={{ marginTop: 16 }} onClick={handleGenerate} disabled={generating}>
                <Dices size={18} /> {generating ? "번호 뽑는 중..." : `번호 생성하기 (${numSets}게임)`}
              </button>
            </section>

            {results.length > 0 && (
              <section className="lg-card">
                <h3 className="lg-card-title">이번 생성 결과</h3>
                <div className="lg-results">
                  {results.map((set, i) => (
                    <div className="lg-result-row" key={i}>
                      <span className="lg-result-idx">{String.fromCharCode(65 + i)}게임</span>
                      <div className="lg-balls-line">
                        {set.map((n, bi) => (
                          <Ball key={`${i}-${n}`} finalValue={n} delay={i * 120 + bi * 130} size={44} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="lg-card">
              <div className="lg-hist-header">
                <h3 className="lg-card-title" style={{ display: "flex", alignItems: "center", gap: 6 }}><History size={14} /> 생성 히스토리</h3>
                {history.length > 0 && <button className="lg-clear-btn" onClick={clearHistory}><Trash2 size={12} /> 전체 삭제</button>}
              </div>
              {!storageReady ? (
                <div className="lg-history-empty">불러오는 중...</div>
              ) : history.length === 0 ? (
                <div className="lg-history-empty">아직 생성 기록이 없어요. 번호를 뽑아보세요!</div>
              ) : (
                <div>
                  {history.map((h) => (
                    <div className="lg-history-row" key={h.id}>
                      <span className="lg-history-time">{h.time}</span>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
                        {h.sets.map((set, si) => (
                          <div className="lg-history-balls" key={si}>
                            {set.map((n) => <Ball key={n} finalValue={n} size={24} />)}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {tab === "stats" && <StatsPanel />}
      </div>
    </div>
  );
}
