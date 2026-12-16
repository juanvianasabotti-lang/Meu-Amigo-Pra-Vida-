// Meu Amigo pra Vida · e-mails da central Laços (Resend)
//   lembretes          18h: quem tem conversa sem resposta há mais de 2 h (1 por dia, no máximo)
//   acompanhamentos    10h: pede notícias do animal 7, 30 e 90 dias depois da adoção
//   comunicado&id=...  envia um comunicado da equipe por e-mail
// Só o agendador (x-cron-secret) chama esta função.
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") || "";
const FROM = Deno.env.get("EMAIL_FROM") || "Meu Amigo pra Vida <ola@meuamigopravida.com.br>";
const SITE = (Deno.env.get("SITE_URL") || "https://www.meuamigopravida.com.br").replace(/\/$/, "");
const C = { laranja: "#D64000", preto: "#141414", creme: "#FFF6EC", cinza: "#6B6560", amarelo: "#FFCF00", verde: "#13804A", azul: "#005FFF" };

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`db ${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const rpc = (fn: string, args: Record<string, unknown> = {}) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const F = "font-family:'Poppins','Segoe UI',Helvetica,Arial,sans-serif";

function layout(color: string, kicker: string, title: string, body: string, footer: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:${C.creme};${F}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td style="background:${color};border-radius:24px 24px 0 0;padding:26px 30px"><img src="${SITE}/assets/img/email-logo.png" width="120" alt="Meu Amigo pra Vida" style="display:block;width:120px;height:auto;border:0">
<p style="margin:20px 0 6px;color:${C.amarelo};font-size:12px;font-weight:800;letter-spacing:2px;text-transform:uppercase">${esc(kicker)}</p>
<h1 style="margin:0;color:#fff;font-size:27px;line-height:1.15;font-weight:800">${esc(title)}</h1></td></tr>
<tr><td style="background:#fff;border-radius:0 0 24px 24px;padding:26px 30px 30px;font-size:15px;line-height:1.6;color:${C.preto}">${body}</td></tr>
<tr><td style="padding:20px;color:${C.cinza};font-size:12px;line-height:1.6;text-align:center">${footer}<br>Meu Amigo pra Vida · Diadema, SP · <a href="${SITE}" style="color:${C.cinza}">meuamigopravida.com.br</a></td></tr>
</table></td></tr></table></body></html>`;
}
const btn = (href: string, label: string, bg = C.laranja) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px"><tr><td style="background:${bg};border-radius:999px"><a href="${href}" style="display:inline-block;padding:13px 24px;color:#fff;font-weight:800;text-decoration:none;${F}">${esc(label)} &rarr;</a></td></tr></table>`;

async function send(list: { to: string; subject: string; html: string; text: string; tag: string }[]): Promise<{ id?: string; error?: string }[]> {
  if (!RESEND_KEY) return list.map(() => ({ error: "RESEND_API_KEY não configurada" }));
  const out: { id?: string; error?: string }[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const r = await fetch("https://api.resend.com/emails/batch", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(chunk.map((m) => ({ from: FROM, to: [m.to], reply_to: "ola@meuamigopravida.com.br", subject: m.subject, html: m.html, text: m.text, tags: [{ name: "tipo", value: m.tag }] }))) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(j.data)) chunk.forEach((_, k) => out.push({ id: j.data[k]?.id }));
    else chunk.forEach(() => out.push({ error: `${r.status} ${j.message || ""}` }));
  }
  return out;
}
async function log(rows: { kind: string; user_id: string | null; period_key: string; status: string; provider_id?: string | null; error?: string | null }[]) {
  if (rows.length) await db("email_log", { method: "POST", body: JSON.stringify(rows) }).catch(() => {});
}
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json; charset=utf-8" } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const acao = url.searchParams.get("acao") || "";
  try {
    const secret = req.headers.get("x-cron-secret") || "";
    if (!secret || (await rpc("emails_check_secret", { p_secret: secret })) !== true) return json({ error: "não autorizado" }, 401);
    const day = new Date().toISOString().slice(0, 10);

    if (acao === "lembretes") {
      const rows = (await rpc("central_email_unread")) || [];
      const mails = rows.map((r: any) => ({ to: r.email, tag: "lembrete",
        subject: r.threads > 1 ? `${r.threads} conversas esperando sua resposta` : `Resposta pendente: ${r.preview}`,
        text: `Você tem ${r.threads} conversa(s) esperando resposta na central: ${SITE}/central?e=precisa`,
        html: layout(C.laranja, "Central Laços", r.threads > 1 ? `${r.threads} conversas esperam por você` : "Tem alguém esperando sua resposta",
          `<p>${r.name ? `Oi, ${esc(r.name)}! ` : ""}${r.threads > 1 ? `Há ${r.threads} conversas com mensagens novas, entre elas <b>${esc(r.preview)}</b>.` : `Chegou uma mensagem em <b>${esc(r.preview)}</b>.`} Responder rápido faz toda a diferença: animal com conversa ágil vai para casa mais cedo.</p>${btn(`${SITE}/central?e=precisa`, "Abrir a central")}`,
          "Você recebe no máximo um lembrete por dia, só quando há mensagem sem resposta.") }));
      const res = await send(mails);
      await log(rows.map((r: any, i: number) => ({ kind: "lembrete", user_id: r.user_id, period_key: day, status: res[i].id ? "enviado" : "erro", provider_id: res[i].id || null, error: res[i].error || null })));
      return json({ enviados: res.filter((r) => r.id).length });
    }

    if (acao === "acompanhamentos") {
      const rows = (await rpc("central_email_checkins")) || [];
      const mails = rows.map((r: any) => ({ to: r.email, tag: "acompanhamento",
        subject: `Como está ${r.animal}? (${r.day_mark} dias juntos)`,
        text: `Conte como está ${r.animal}: ${SITE}/central?c=a:${r.app_id}`,
        html: layout(C.verde, `${r.day_mark} dias de adoção`, `Como está ${r.animal}?`,
          `<p>${r.name ? `Oi, ${esc(r.name)}! ` : ""}Já faz ${r.day_mark} dias que ${esc(r.animal)} foi para casa. A ONG que cuidou dele adoraria saber como vocês estão. Leva menos de um minuto: escolha como está, escreva uma novidade e, se quiser, mande uma foto.</p>
           <p>Se surgiu alguma dificuldade, conte também. A ONG pode ajudar, e devolver ou abandonar nunca é o caminho.</p>${btn(`${SITE}/central?c=a:${r.app_id}`, "Mandar notícias", C.verde)}`,
          "Você recebe este pedido 7, 30 e 90 dias depois da adoção.") }));
      const res = await send(mails);
      for (let i = 0; i < rows.length; i++) if (res[i].id) await db(`adoption_checkins?id=eq.${rows[i].checkin_id}`, { method: "PATCH", body: JSON.stringify({ emailed_at: new Date().toISOString() }) });
      await log(rows.map((r: any, i: number) => ({ kind: "acompanhamento", user_id: null, period_key: r.checkin_id, status: res[i].id ? "enviado" : "erro", provider_id: res[i].id || null, error: res[i].error || null })));
      return json({ enviados: res.filter((r) => r.id).length });
    }

    if (acao === "comunicado") {
      const id = url.searchParams.get("id") || "";
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "id inválido" }, 400);
      const ann = (await db(`announcements?id=eq.${id}&select=*`))?.[0];
      if (!ann || ann.emailed_at) return json({ skipped: true });
      const people = (await rpc("central_email_audience", { p_announcement: id })) || [];
      const link = ann.link ? (ann.link.startsWith("/") ? SITE + ann.link : ann.link) : `${SITE}/central?e=comunicados`;
      const paras = String(ann.body).split(/\n{2,}/).map((t: string) => `<p>${esc(t).replace(/\n/g, "<br>")}</p>`).join("");
      const mails = people.map((p: any) => ({ to: p.email, tag: "comunicado", subject: ann.title, text: `${ann.title}\n\n${ann.body}\n\n${link}`,
        html: layout(C.preto, "Comunicado da equipe", ann.title, `${p.name ? `<p>Oi, ${esc(p.name)}!</p>` : ""}${paras}${btn(link, ann.link ? "Saiba mais" : "Ver na central")}`,
          ann.audience === "ongs" || ann.audience === "empresas" ? "Aviso operacional para organizações parceiras." : `Você recebe porque aceitou novidades. <a href="${SITE}/minha-conta#privacidade" style="color:${C.cinza}">Ajustar</a>`) }));
      const res = await send(mails);
      await db(`announcements?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ emailed_at: new Date().toISOString() }) });
      await log(people.map((p: any, i: number) => ({ kind: "comunicado", user_id: p.user_id, period_key: id, status: res[i].id ? "enviado" : "erro", provider_id: res[i].id || null, error: res[i].error || null })));
      return json({ enviados: res.filter((r) => r.id).length });
    }
    return json({ error: "ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
