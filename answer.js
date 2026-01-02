export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const query = body.query;

    if (!query || query.trim().length < 3) {
      return json({ error: "Soru çok kısa." }, 400);
    }

    /* =====================================================
       1) WEB ARAMA (Google üzerinden – Serper.dev)
       ===================================================== */
    const searchResponse = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: {
        "X-API-KEY": env.SERPER_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        q: query,
        gl: "tr",
        hl: "tr",
        num: 5,
      }),
    });

    if (!searchResponse.ok) {
      return json({ error: "Arama servisi çalışmıyor." }, 500);
    }

    const searchData = await searchResponse.json();
    const results = searchData.organic || [];

    if (results.length === 0) {
      return json({
        answer: "Bu soruyla ilgili güvenilir bir kaynak bulunamadı.",
        sources: [],
        fetched_at: now(),
      });
    }

    /* =====================================================
       2) KAYNAK METNİ HAZIRLA
       ===================================================== */
    const sources = results.slice(0, 5).map((r, i) => ({
      id: i + 1,
      title: r.title,
      url: r.link,
      site: getHost(r.link),
      snippet: r.snippet || "",
    }));

    const contextText = sources
      .map(
        (s) =>
          `Kaynak #${s.id}\nBaşlık: ${s.title}\nÖzet: ${s.snippet}\nURL: ${s.url}`
      )
      .join("\n\n");

    /* =====================================================
       3) OPENAI İLE CEVAP ÜRET
       ===================================================== */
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
        "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: "Cevapları k
