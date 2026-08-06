// Vercel Serverless Function
// 배포 경로: /api/lotto
// 예시 호출: GET /api/lotto?drwNo=1180

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();

  const drwNo = parseInt(req.query.drwNo, 10);
  if (!drwNo || drwNo < 1) {
    return res.status(400).json({ error: "drwNo 파라미터(회차 번호)가 필요합니다." });
  }

  try {
    const url = `https://www.dhlottery.co.kr/common.do?method=getLottoNumber&drwNo=${drwNo}`;
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LottoStatsBot/1.0)" },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    if (data.returnValue !== "success") {
      return res.status(404).json({ error: `${drwNo}회차 데이터를 찾을 수 없습니다.` });
    }

    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=43200");
    return res.status(200).json({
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
      totalSales: data.totSellamnt,
      firstPrize: data.firstWinamnt,
      firstWinnerCount: data.firstPrzwnerCo,
    });
  } catch (err) {
    return res.status(500).json({ error: "조회 중 오류가 발생했습니다.", detail: String(err) });
  }
}
