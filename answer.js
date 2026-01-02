export default async function handler(req, res) {
  try {
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    const { query } = req.body || {};
    if (!query || String(query).trim().length < 3) {
      return res.status(400).json({ error: "Soru çok kısa." });
    }

    // 1) Web search (Serper)
    const searchResponse = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: {
        "X-API-KEY": process.env.SERPER_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, gl: "tr", hl: "tr", num: 5 }),
    });

    if (!searchResponse.ok) {
      const t = await searchResponse.text().catch(() => "");
      return res.status(500).json({ error: `Arama hatası: ${searchResponse.status} ${t}` });
    }

    const searchData = await searchResponse.json();
    const results = (searchData.organic || []).slice(0, 5);

    const sources = results.map((r, i) => ({
      id: i + 1,
      title: r.title,
      url: r.link,
      site: safeHost(r.link),
      date: r.date || null,
      snippet: r.snippet || "",
    }));

    if (!sources.length) {
      return res.json({
        answer: "Bu soruyla ilgili güvenilir bir kaynak bulunamadı.",
        sources: [],
        fetched_at: new Date().toISOString(),
        model: "gpt-4.1-mini",
      });
    }

    const contextText = sources
      .map(s => `Kaynak #${s.id}\nBaşlık: ${s.title}\nÖzet: ${s.snippet}\nURL: ${s.url}`)
      .join("\n\n");

    // 2) OpenAI answer
    const prompt = `
Sen Türkçe cevap veren bir bilgi asistanısın.
KURALLAR:
- SADECE aşağıdaki kaynak bilgilerine dayan
- Uydurma yapma
- Emin değilsen açıkça belirt
- Cevap sonunda kaynak numaralarını yaz (örn: Kaynak: #1, #3)

SORU:
${query}

KAYNAKLAR:
${contextText}
`.trim();

    const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: "Cevapları kısa, net ve kaynaklı yaz." },
          { role: "user", content: prompt },
        ],
      }),
    });

    if (!aiResponse.ok) {
      const t = await aiResponse.text().catch(() => "");
      return res.status(500).json({ error: `AI hatası: ${aiResponse.status} ${t}` });
    }

    const aiData = await aiResponse.json();
    const answer = aiData.choices?.[0]?.message?.content?.trim() || "Cevap üretilemedi.";

    res.json({
      answer,
      sources: sources.map(({ title, url, site, date }) => ({ title, url, site, date })),
      fetched_at: new Date().toISOString(),
      model: "gpt-4.1-mini",
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Sunucu hatası" });
  }
}

function safeHost(url) {
  try { return new URL(url).host; } catch { return ""; }
}
