// Vercel Serverless Function
// 배포 경로: /api/lotto-range
// 예시 호출: GET /api/lotto-range?count=30
//           GET /api/lotto-range?count=10&latest=1180   (1180회부터 역순 10개)
//
// 동행복권은 공식 공개 API를 제공하지 않지만, 홈페이지가 내부적으로 아래 URL을
// 호출해 회차별 결과를 JSON으로 받아온다. 브라우저에서 직접 fetch하면 CORS로
// 막히므로, 이 서버리스 함수가 서버 사이드에서 대신 호출한 뒤 우리 프런트엔드에
// 넘겨준다.
//
// 참고: 이 구조는 동행복권이 공식적으로 제공/보증하는 API가 아니라 페이지 내부
// 호출을 그대로 활용하는 방식이라, 향후 URL이나 응답 구조가 예고 없이 바뀔 수
// 있다. 실서비스에 쓴다면 정기적으로 정상 동작을 확인하는 헬스체크를 두는 걸
// 권장한다.

const FIRST_DRAW_DATE = new Date("2002-12-07T00:00:00+09:00"); // 로또 1회차 추첨일
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function estimateLatestRound() {
  const now = new Date();
  const diff = now.getTime() - FIRST_DRAW_DATE.getTime();
  const weeksPassed = Math.floor(diff / WEEK_MS);
  // 매주 토요일 추첨이라 여유를 두고 최신 회차를 살짝 보수적으로 추정한다.
  return Math.max(1, weeksPassed + 1);
}

async function fetchOneRound(drwNo) {
  const url = `https://www.dhlottery.co.kr/common.do?method=getLottoNumber&drwNo=${drwNo}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; LottoStatsBot/1.0)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.returnValue !== "success") return null;
  return {
    round: data.drwNo,
    date: data.drwNoDate,
    numbers: [
      data.drwtNo1,
      data.drwtNo2,
      data.drwtNo3,
      data.drwtNo4,
      data.drwtNo5,
      data.drwtNo6,
    ].sort((a, b) => a - b),
    bonus: data.bnusNo,
  };
}

// 동행복권 서버에 부담을 주지 않도록 소량씩 나눠서 병렬 요청한다.
async function fetchInBatches(rounds, batchSize = 5) {
  const results = [];
  for (let i = 0; i < rounds.length; i += batchSize) {
    const batch = rounds.slice(i, i + batchSize);
    const settled = await Promise.allSettled(batch.map(fetchOneRound));
    settled.forEach((s) => {
      if (s.status === "fulfilled" && s.value) results.push(s.value);
    });
  }
  return results;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    const count = Math.min(Math.max(parseInt(req.query.count, 10) || 30, 1), 100);
    const latest = parseInt(req.query.latest, 10) || estimateLatestRound();
    const rounds = [];
    for (let r = latest; r > latest - count && r >= 1; r--) rounds.push(r);

    const draws = await fetchInBatches(rounds);
    draws.sort((a, b) => b.round - a.round);

    // 하루 단위로 캐시해서 동행복권 서버 호출을 줄인다.
    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=43200");
    return res.status(200).json({
      requestedCount: count,
      returnedCount: draws.length,
      latestRoundEstimate: latest,
      draws,
    });
  } catch (err) {
    return res.status(500).json({ error: "조회 중 오류가 발생했습니다.", detail: String(err) });
  }
}
