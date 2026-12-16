// =============================================================================
// Meu Amigo pra Vida · e-mails automáticos (Resend)
//
// Ações (?acao=...):
//   relatorio         relatório semanal da equipe (admins)            pg_cron: segunda 08:00
//   resumo            resumo semanal de animais (quem aceitou e-mails) pg_cron: quinta 10:00
//   metas-alerta      metas em risco no meio do mês (admins)          pg_cron: dia 20
//   metas-fechamento  metas batidas / não batidas do mês (admins)      pg_cron: dia 1
//                     + comemoração para a comunidade se a meta de adoções foi batida
//   previa&tipo=...   devolve o HTML sem enviar (admin logado)
//   teste&tipo=...    envia só para o admin logado
//   sair&t=TOKEN      descadastro (GET pelo link ou POST "one-click")
//
// Segredos: RESEND_API_KEY (obrigatório), EMAIL_FROM (opcional).
// Chamadas do agendador trazem x-cron-secret; as do site trazem o login de um admin.
// =============================================================================

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") || "";
const FROM = Deno.env.get("EMAIL_FROM") || "Meu Amigo pra Vida <ola@meuamigopravida.com.br>";
const REPLY_TO = "ola@meuamigopravida.com.br";
const SITE = (Deno.env.get("SITE_URL") || "https://www.meuamigopravida.com.br").replace(/\/$/, "");
const FN_URL = `${SB_URL}/functions/v1/emails`;

const C = { laranja: "#D64000", azul: "#005FFF", rosa: "#D11FA0", amarelo: "#FFCF00", preto: "#141414", creme: "#FFF6EC", cinza: "#6B6560", linha: "#EDE3D6", verde: "#13804A", vermelho: "#C62828" };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// ---------------------------------------------------------------------------
// Banco (PostgREST com a chave de serviço)
// ---------------------------------------------------------------------------
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`db ${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const rpc = (fn: string, args: Record<string, unknown>) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

async function log(kind: string, user_id: string | null, period_key: string, status = "enviado", provider_id: string | null = null, error: string | null = null) {
  try { await db("email_log", { method: "POST", body: JSON.stringify({ kind, user_id, period_key, status, provider_id, error }) }); } catch { /* registro não pode derrubar o envio */ }
}

// ---------------------------------------------------------------------------
// Datas (fuso de Brasília)
// ---------------------------------------------------------------------------
const brToday = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtDia = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const num = (n: number) => new Intl.NumberFormat("pt-BR").format(Math.round(n || 0));
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

function isoWeekKey(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-S${String(Math.ceil(((t.getTime() - y.getTime()) / 864e5 + 1) / 7)).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// HTML (tabelas, estilos inline: funciona em Gmail, Outlook e Apple Mail)
// ---------------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const FONT = "font-family:'Poppins','Segoe UI',Helvetica,Arial,sans-serif";

function layout(o: { preheader: string; color?: string; kicker: string; title: string; intro?: string; body: string; footer?: string }) {
  const color = o.color || C.laranja;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:${C.creme};${FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.preheader)}&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.creme}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px">
<tr><td style="background:${color};border-radius:24px 24px 0 0;padding:28px 32px 26px">
  <a href="${SITE}/?utm_source=email&utm_medium=email" style="text-decoration:none"><img src="${SITE}/assets/img/email-logo.png" width="132" alt="Meu Amigo pra Vida" style="display:block;border:0;width:132px;height:auto"></a>
  <p style="margin:22px 0 6px;color:${C.amarelo};font-size:12px;font-weight:800;letter-spacing:2px;text-transform:uppercase">${esc(o.kicker)}</p>
  <h1 style="margin:0;color:#fff;font-size:30px;line-height:1.1;font-weight:800;letter-spacing:-0.5px">${esc(o.title)}</h1>
  ${o.intro ? `<p style="margin:12px 0 0;color:#fff;font-size:16px;line-height:1.5">${o.intro}</p>` : ""}
</td></tr>
<tr><td style="background:#fff;border-radius:0 0 24px 24px;padding:28px 32px 32px">${o.body}</td></tr>
<tr><td style="padding:22px 18px;color:${C.cinza};font-size:12px;line-height:1.6;text-align:center">
  ${o.footer || ""}
  <p style="margin:8px 0 0">Meu Amigo pra Vida · Diadema, SP · <a href="${SITE}" style="color:${C.cinza}">meuamigopravida.com.br</a><br>Doação é sempre gratuita. Venda de animais não é permitida.</p>
</td></tr></table></td></tr></table></body></html>`;
}

const btn = (href: string, label: string, bg = C.laranja, fg = "#fff") =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 4px"><tr><td style="background:${bg};border-radius:999px">
  <a href="${href}" style="display:inline-block;padding:14px 26px;color:${fg};font-size:15px;font-weight:800;text-decoration:none;${FONT}">${esc(label)} &rarr;</a></td></tr></table>`;

const h2 = (t: string, color = C.preto) => `<h2 style="margin:28px 0 12px;font-size:19px;line-height:1.25;color:${color};font-weight:800">${esc(t)}</h2>`;
const p = (t: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${C.preto}">${t}</p>`;

function kpiGrid(items: { label: string; value: string; note?: string; tone?: "up" | "down" | "flat" }[]) {
  const cells = items.map((k) => {
    const color = k.tone === "up" ? C.verde : k.tone === "down" ? C.vermelho : C.cinza;
    return `<td width="50%" valign="top" style="padding:6px"><div style="border:1px solid ${C.linha};border-radius:16px;padding:14px 16px">
      <div style="font-size:12px;color:${C.cinza};font-weight:600">${esc(k.label)}</div>
      <div style="font-size:26px;font-weight:800;color:${C.preto};line-height:1.2;margin-top:2px">${esc(k.value)}</div>
      ${k.note ? `<div style="font-size:12px;color:${color};font-weight:700;margin-top:2px">${esc(k.note)}</div>` : ""}
    </div></td>`;
  });
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>${cells[i]}${cells[i + 1] || '<td width="50%"></td>'}</tr>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px">${rows.join("")}</table>`;
}

function delta(cur: number, prev: number): { note: string; tone: "up" | "down" | "flat" } {
  if (!prev && !cur) return { note: "igual à semana anterior", tone: "flat" };
  if (!prev) return { note: `+${num(cur)} (semana anterior sem dados)`, tone: "up" };
  const d = Math.round(((cur - prev) / prev) * 100);
  if (d === 0) return { note: "igual à semana anterior", tone: "flat" };
  return { note: `${d > 0 ? "▲ +" : "▼ "}${d}% vs. semana anterior`, tone: d > 0 ? "up" : "down" };
}

function bar(label: string, done: number, target: number, projected?: number) {
  const ratio = Math.min(1, target ? done / target : 0);
  const w = Math.max(2, Math.round(ratio * 100));
  const hit = done >= target;
  const risk = !hit && projected !== undefined && projected < target;
  const color = hit ? C.verde : risk ? C.vermelho : C.azul;
  const status = hit ? "Meta batida" : risk ? `Em risco · projeção ${num(projected!)}` : projected !== undefined ? `No ritmo · projeção ${num(projected)}` : "";
  return `<div style="margin:0 0 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:14px;font-weight:700;color:${C.preto}">${esc(label)}</td>
      <td align="right" style="font-size:14px;font-weight:800;color:${C.preto}">${num(done)} / ${num(target)} <span style="color:${color}">(${pct(done, target)}%)</span></td></tr></table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;background:${C.linha};border-radius:999px"><tr>
      <td width="${w}%" style="background:${color};border-radius:999px;height:10px;font-size:0;line-height:0">&nbsp;</td><td style="font-size:0;line-height:0">&nbsp;</td></tr></table>
    ${status ? `<div style="font-size:12px;color:${color};font-weight:700;margin-top:4px">${esc(status)}</div>` : ""}
  </div>`;
}

const GOAL_LABEL: Record<string, string> = { adocoes: "Adoções", animais_publicados: "Animais publicados", cadastros: "Novos cadastros", visitas: "Visitas ao site" };
const goalValue = (stats: any, metric: string) => Number(stats[metric] ?? 0);

// ---------------------------------------------------------------------------
// Envio (Resend)
// ---------------------------------------------------------------------------
type Mail = { to: string; subject: string; html: string; text: string; unsub?: string; tags?: { name: string; value: string }[] };

function payload(m: Mail) {
  const o: any = { from: FROM, to: [m.to], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text, tags: m.tags };
  if (m.unsub) o.headers = { "List-Unsubscribe": `<${m.unsub}>, <mailto:${REPLY_TO}?subject=descadastrar>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  return o;
}

async function sendOne(m: Mail): Promise<{ id?: string; error?: string }> {
  if (!RESEND_KEY) return { error: "RESEND_API_KEY não configurada" };
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(payload(m)) });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { id: j.id } : { error: `${r.status} ${j.message || JSON.stringify(j)}` };
}

async function sendBatch(list: Mail[]): Promise<{ id?: string; error?: string }[]> {
  if (!RESEND_KEY) return list.map(() => ({ error: "RESEND_API_KEY não configurada" }));
  const out: { id?: string; error?: string }[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const r = await fetch("https://api.resend.com/emails/batch", { method: "POST", headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(chunk.map(payload)) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(j.data)) chunk.forEach((_, k) => out.push({ id: j.data[k]?.id }));
    else chunk.forEach(() => out.push({ error: `${r.status} ${j.message || JSON.stringify(j)}` }));
    if (i + 100 < list.length) await new Promise((res) => setTimeout(res, 600));
  }
  return out;
}

async function adminEmails(): Promise<{ id: string; email: string; name: string }[]> {
  const roles = await db("user_roles?select=user_id&role=eq.admin");
  if (!roles?.length) return [];
  const ids = roles.map((r: any) => r.user_id).join(",");
  const profs = await db(`profiles?select=id,email,display_name,full_name&id=in.(${ids})`);
  return (profs || []).filter((p: any) => p.email).map((p: any) => ({ id: p.id, email: p.email, name: (p.display_name || p.full_name || "").split(" ")[0] }));
}

// ---------------------------------------------------------------------------
// 1) Relatório semanal da equipe
// ---------------------------------------------------------------------------
async function buildReport(manual: boolean) {
  const today = brToday();
  // automático (segunda): semana anterior de segunda a domingo; manual: últimos 7 dias
  const end = manual ? addDays(today, 1) : addDays(today, -((today.getDay() + 6) % 7));
  const start = addDays(end, -7);
  const prevStart = addDays(start, -7);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const [cur, prev, month, goals] = await Promise.all([
    rpc("emails_period_stats", { p_from: iso(start), p_to: iso(end) }),
    rpc("emails_period_stats", { p_from: iso(prevStart), p_to: iso(start) }),
    rpc("emails_period_stats", { p_from: iso(monthStart), p_to: iso(addDays(today, 1)) }),
    db("team_goals?select=metric,monthly_target&active=eq.true"),
  ]);
  const last = addDays(end, -1);
  const periodo = `${fmtDia(start)} a ${fmtDia(last)}`;
  const medidas = Number(cur.visitas_medidas || 0);
  const saida = medidas ? pct(cur.sairam_na_primeira, medidas) : null;
  const tipos = cur.cadastros_tipo || {};
  const tiposTxt = ["pessoa", "ong", "empresa"].filter((t) => tipos[t]).map((t) => `${tipos[t]} ${t === "pessoa" ? (tipos[t] > 1 ? "pessoas" : "pessoa") : t === "ong" ? (tipos[t] > 1 ? "ONGs" : "ONG") : (tipos[t] > 1 ? "empresas" : "empresa")}`).join(", ");

  const daysIn = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const elapsed = today.getDate();
  const goalsHtml = (goals || []).map((g: any) => {
    const done = goalValue(month, g.metric);
    return bar(GOAL_LABEL[g.metric] || g.metric, done, g.monthly_target, Math.round((done / Math.max(1, elapsed)) * daysIn));
  }).join("");

  // leituras automáticas (curtas, só fatos)
  const insights: string[] = [];
  const dv = cur.visitas - prev.visitas;
  if (prev.visitas && Math.abs(dv) / prev.visitas >= 0.15) insights.push(`As visitas ${dv > 0 ? "subiram" : "caíram"} ${Math.abs(pct(dv, prev.visitas))}% em relação à semana anterior.`);
  if (saida !== null && saida >= 60) insights.push(`${saida}% das visitas saíram na primeira página. Vale reforçar o botão "Quero adotar" e os animais logo no topo.`);
  if (cur.visitas && cur.celular / Math.max(1, cur.paginas_vistas) >= 0.6) insights.push(`A maior parte do público usa celular (${pct(cur.celular, cur.paginas_vistas)}% das páginas vistas).`);
  if (cur.pedidos_adocao === 0 && cur.visitas > 0) insights.push("Nenhum pedido de adoção na semana: divulgar animais específicos nas redes costuma destravar pedidos.");
  if (Number(cur.pendencias_moderacao) > 0) insights.push(`${cur.pendencias_moderacao} item(ns) aguardando moderação.`);
  const top = (cur.top_paginas || []).map((t: any) => `<tr><td style="padding:7px 0;border-bottom:1px solid ${C.linha};font-size:14px;color:${C.preto}">${esc(t.path)}</td><td align="right" style="padding:7px 0;border-bottom:1px solid ${C.linha};font-size:14px;font-weight:700">${num(t.views)}</td></tr>`).join("");

  const body = `
  ${p(`Resumo de ${periodo}. Os números de visitas são contados sem cookies e sem identificar ninguém.`)}
  ${h2("Quem entrou e quem saiu")}
  ${kpiGrid([
    { label: "Visitas (entraram no site)", value: num(cur.visitas), ...delta(cur.visitas, prev.visitas) },
    { label: "Páginas vistas", value: num(cur.paginas_vistas), ...delta(cur.paginas_vistas, prev.paginas_vistas) },
    { label: "Ficaram e navegaram (2+ páginas)", value: medidas ? num(cur.ficaram) : "—", note: medidas ? `${pct(cur.ficaram, medidas)}% das visitas` : "medição começou em 16/12" },
    { label: "Saíram na primeira página", value: medidas ? num(cur.sairam_na_primeira) : "—", note: saida !== null ? `${saida}% das visitas` : "medição começou em 16/12", tone: saida !== null && saida >= 60 ? "down" : "flat" },
    { label: "Descadastros de e-mail", value: num(cur.descadastros), tone: cur.descadastros > 0 ? "down" : "flat" },
    { label: "Pedidos de exclusão de conta", value: num(cur.pedidos_exclusao), tone: cur.pedidos_exclusao > 0 ? "down" : "flat" },
  ])}
  ${h2("Crescimento e adoções")}
  ${kpiGrid([
    { label: "Novos cadastros", value: num(cur.cadastros), note: tiposTxt || delta(cur.cadastros, prev.cadastros).note, tone: delta(cur.cadastros, prev.cadastros).tone },
    { label: "Animais publicados", value: num(cur.animais_publicados), ...delta(cur.animais_publicados, prev.animais_publicados) },
    { label: "Pedidos de adoção", value: num(cur.pedidos_adocao), ...delta(cur.pedidos_adocao, prev.pedidos_adocao) },
    { label: "Adoções concluídas", value: num(cur.adocoes), ...delta(cur.adocoes, prev.adocoes) },
    { label: "ONGs e empresas novas", value: num(cur.organizacoes_novas) },
    { label: "Disponíveis agora", value: num(cur.disponiveis_agora), note: "animais esperando um lar" },
  ])}
  ${goalsHtml ? h2(`Metas de ${MESES[today.getMonth()]} (até hoje)`) + goalsHtml : ""}
  ${insights.length ? h2("O que chama atenção") + `<ul style="margin:0;padding-left:18px">${insights.map((i) => `<li style="font-size:15px;line-height:1.6;margin:0 0 6px;color:${C.preto}">${esc(i)}</li>`).join("")}</ul>` : ""}
  ${top ? h2("Páginas mais vistas") + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${top}</table>` : ""}
  ${btn(`${SITE}/equipe`, "Abrir o painel da equipe", C.preto)}`;

  const subject = `Relatório semanal · ${num(cur.visitas)} visitas, ${num(cur.cadastros)} cadastros, ${num(cur.adocoes)} adoções (${periodo})`;
  const html = layout({ preheader: `${num(cur.visitas)} visitas, ${saida ?? "—"}% saíram na primeira página, ${num(cur.cadastros)} novos cadastros.`, color: C.preto, kicker: "Relatório semanal da equipe", title: `Semana de ${periodo}`, body, footer: "Você recebe este relatório porque é administrador do Meu Amigo pra Vida." });
  const text = `Relatório semanal ${periodo}\nVisitas: ${cur.visitas}\nPáginas vistas: ${cur.paginas_vistas}\nSaíram na primeira página: ${medidas ? cur.sairam_na_primeira : "—"}\nCadastros: ${cur.cadastros}\nAnimais publicados: ${cur.animais_publicados}\nPedidos de adoção: ${cur.pedidos_adocao}\nAdoções: ${cur.adocoes}\nPainel: ${SITE}/equipe`;
  return { subject, html, text, key: iso(start) };
}

// ---------------------------------------------------------------------------
// 2) Resumo semanal de animais para a comunidade
// ---------------------------------------------------------------------------
function photoUrl(a: any) {
  const ph = (a.animal_photos || []).sort((x: any, y: any) => Number(y.is_cover) - Number(x.is_cover) || (x.position ?? 0) - (y.position ?? 0))[0];
  if (!ph?.storage_path) return `${SITE}/assets/img/og-image.jpg`;
  const s = ph.storage_path as string;
  if (/^https?:\/\//.test(s)) return s;
  if (s.startsWith("/")) return SITE + s;
  return `${SB_URL}/storage/v1/object/public/animal-photos/${s.split("/").map(encodeURIComponent).join("/")}`;
}
const SEXO: Record<string, string> = { macho: "Macho", femea: "Fêmea" };
const PORTE: Record<string, string> = { pequeno: "Porte pequeno", medio: "Porte médio", grande: "Porte grande" };
const IDADE: Record<string, string> = { filhote: "Filhote", adulto: "Adulto", idoso: "Idoso" };

function animalCard(a: any, utm: string, adopted = false) {
  const url = `${SITE}/adote/${encodeURIComponent(a.slug)}?${utm}`;
  const meta = [IDADE[a.age_group], SEXO[a.sex], PORTE[a.size]].filter(Boolean).join(" · ");
  const tag = adopted ? `<span style="display:inline-block;background:${C.verde};color:#fff;font-size:11px;font-weight:800;border-radius:999px;padding:3px 10px">Encontrou um lar</span>`
    : a.is_urgent ? `<span style="display:inline-block;background:${C.rosa};color:#fff;font-size:11px;font-weight:800;border-radius:999px;padding:3px 10px">Urgente</span>` : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:1px solid ${C.linha};border-radius:18px"><tr>
    <td width="132" valign="top" style="padding:10px"><a href="${url}"><img src="${esc(photoUrl(a))}" width="120" height="120" alt="${esc(a.name)}" style="display:block;width:120px;height:120px;object-fit:cover;border-radius:14px;border:0;background:${C.creme}"></a></td>
    <td valign="middle" style="padding:10px 14px 10px 4px">
      ${tag}
      <div style="font-size:20px;font-weight:800;color:${C.preto};margin-top:4px">${esc(a.name)}</div>
      <div style="font-size:13px;color:${C.cinza};margin-top:2px">${esc(meta)}${a.city ? ` · ${esc(a.city)}-${esc(a.state)}` : ""}</div>
      ${adopted ? "" : `<a href="${url}" style="display:inline-block;margin-top:10px;font-size:14px;font-weight:800;color:${C.laranja};text-decoration:none">Conhecer ${esc(a.name)} &rarr;</a>`}
    </td></tr></table>`;
}

async function digestData() {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const sel = "id,name,slug,species,sex,size,age_group,city,state,is_urgent,approved_at,adopted_at,animal_photos(storage_path,is_cover,position)";
  const [novos, adotados, urgentes] = await Promise.all([
    db(`animals?select=${sel}&status=eq.disponivel&approved_at=gte.${since}&order=is_urgent.desc,approved_at.desc&limit=40`),
    db(`animals?select=${sel}&status=eq.adotado&adopted_at=gte.${since}&order=adopted_at.desc&limit=12`),
    db(`animals?select=${sel}&status=eq.disponivel&is_urgent=eq.true&approved_at=lt.${since}&order=approved_at.asc&limit=4`),
  ]);
  return { novos: novos || [], adotados: adotados || [], urgentes: urgentes || [] };
}

function digestMail(d: { novos: any[]; adotados: any[]; urgentes: any[] }, pref: { species: string[]; state: string | null; token: string }, name: string, favAdopted: any[], key: string) {
  const utm = `utm_source=email&utm_medium=email&utm_campaign=resumo-${key}`;
  const want = (a: any) => pref.species.includes(a.species);
  const near = (a: any) => (pref.state && a.state === pref.state ? 0 : 1);
  const novos = d.novos.filter(want).sort((a, b) => near(a) - near(b)).slice(0, 6);
  const urg = d.urgentes.filter(want).slice(0, 2);
  const adot = d.adotados.slice(0, 4);
  if (!novos.length && !adot.length && !urg.length && !favAdopted.length) return null;

  const caes = novos.filter((a) => a.species === "cao").length, gatos = novos.filter((a) => a.species === "gato").length;
  const partes = [caes ? `${caes} ${caes > 1 ? "cães" : "cão"}` : "", gatos ? `${gatos} ${gatos > 1 ? "gatos" : "gato"}` : ""].filter(Boolean).join(" e ");
  const first = novos[0]?.name;
  const subject = novos.length
    ? `${first}${novos.length > 1 ? ` e mais ${novos.length - 1}` : ""} ${novos.length > 1 ? "estão" : "está"} esperando um lar`
    : adot.length ? `${adot.length} ${adot.length > 1 ? "amigos encontraram" : "amigo encontrou"} um lar esta semana` : "Novidades do Meu Amigo pra Vida";

  const unsub = `${FN_URL}?acao=sair&t=${pref.token}`;
  const body = `
    ${p(`${name ? `Oi, ${esc(name)}! ` : ""}${novos.length ? `Esta semana chegaram ${partes} para adoção${pref.state ? `, com prioridade para quem está em ${esc(pref.state)}` : ""}.` : "Esta semana foi de finais felizes."} Adotar é gratuito, e cada pedido é avaliado pela ONG ou protetor responsável.`)}
    ${favAdopted.length ? h2("Uma notícia sobre quem você favoritou", C.verde) + favAdopted.map((a) => animalCard(a, utm, true)).join("") + p("Ele já está num lar. Que tal conhecer quem ainda espera?") : ""}
    ${novos.length ? h2("Chegaram esta semana") + novos.map((a) => animalCard(a, utm)).join("") : ""}
    ${urg.length ? h2("Esperando há mais tempo", C.rosa) + urg.map((a) => animalCard(a, utm)).join("") : ""}
    ${btn(`${SITE}/adote?${utm}`, "Ver todos os animais")}
    ${adot.length ? h2("Encontraram um lar", C.verde) + p(`${adot.map((a) => esc(a.name)).join(", ")} ${adot.length > 1 ? "não estão mais disponíveis: foram adotados" : "não está mais disponível: foi adotado"} esta semana. Obrigado a todo mundo que compartilhou!`) : ""}
    ${h2("Não pode adotar agora?")}
    ${p(`Você ainda ajuda: compartilhe um animal com quem está procurando, ou <a href="${SITE}/doar?${utm}#ongs-pix" style="color:${C.laranja};font-weight:700">apoie uma ONG verificada via Pix</a>. O dinheiro vai direto para a ONG.`)}`;
  const html = layout({ preheader: novos.length ? `${partes} para adoção esta semana. Adotar é gratuito.` : "Os finais felizes desta semana.", kicker: "Resumo da semana", title: novos.length ? "Tem amigo novo esperando por você" : "Finais felizes da semana", body,
    footer: `Você recebe este resumo porque aceitou receber novidades do Meu Amigo pra Vida.<br><a href="${SITE}/minha-conta#privacidade" style="color:${C.cinza}">Ajustar preferências</a> · <a href="${unsub}" style="color:${C.cinza}">Não quero mais receber</a>` });
  const text = `${novos.map((a) => `${a.name}: ${SITE}/adote/${a.slug}`).join("\n")}\n\nVer todos: ${SITE}/adote\nDescadastrar: ${unsub}`;
  return { subject, html, text, unsub };
}

async function recipients() {
  // Consentimento de marketing mais recente de cada pessoa precisa ser "sim".
  const cons = await db("consents?select=user_id,granted,created_at&consent_type=eq.marketing&order=created_at.desc&limit=50000");
  const latest = new Map<string, boolean>();
  for (const c of cons || []) if (!latest.has(c.user_id)) latest.set(c.user_id, c.granted);
  const ids = [...latest].filter(([, g]) => g).map(([id]) => id);
  if (!ids.length) return [];
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const part = ids.slice(i, i + 150).join(",");
    const [profs, prefs] = await Promise.all([
      db(`profiles?select=id,email,display_name,full_name,state&id=in.(${part})`),
      db(`email_prefs?select=user_id,digest,species,state,unsubscribe_token&user_id=in.(${part})`),
    ]);
    const pm = new Map((prefs || []).map((x: any) => [x.user_id, x]));
    const missing = (profs || []).filter((x: any) => !pm.has(x.id));
    if (missing.length) {
      const created = await db("email_prefs?on_conflict=user_id&select=user_id,digest,species,state,unsubscribe_token", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(missing.map((x: any) => ({ user_id: x.id, state: x.state || null }))),
      });
      for (const c of created || []) pm.set(c.user_id, c);
    }
    for (const pr of profs || []) {
      const pf: any = pm.get(pr.id);
      if (!pr.email || !pf?.digest) continue;
      out.push({ id: pr.id, email: pr.email, name: (pr.display_name || pr.full_name || "").split(" ")[0], species: pf.species || ["cao", "gato"], state: pf.state || pr.state || null, token: pf.unsubscribe_token });
    }
  }
  return out;
}

async function runDigest(onlyEmail?: { id: string; email: string; name: string }) {
  const key = isoWeekKey(brToday());
  const d = await digestData();
  if (!d.novos.length && !d.adotados.length && !onlyEmail) return { skipped: "sem animais novos ou adotados na semana" };
  let people = onlyEmail ? [{ ...onlyEmail, species: ["cao", "gato"], state: null, token: "teste" }] : await recipients();
  if (!onlyEmail) {
    const done = await db(`email_log?select=user_id&kind=eq.resumo&period_key=eq.${key}&status=eq.enviado`);
    const sent = new Set((done || []).map((x: any) => x.user_id));
    people = people.filter((x: any) => !sent.has(x.id));
  }
  // favoritos que foram adotados na semana, por pessoa
  const favMap = new Map<string, any[]>();
  if (d.adotados.length && people.length) {
    const favs = await db(`favorites?select=user_id,animal_id&animal_id=in.(${d.adotados.map((a) => a.id).join(",")})`);
    const byId = new Map(d.adotados.map((a) => [a.id, a]));
    for (const f of favs || []) { const l = favMap.get(f.user_id) || []; l.push(byId.get(f.animal_id)); favMap.set(f.user_id, l); }
  }
  const mails: { who: any; mail: Mail }[] = [];
  for (const who of people) {
    const m = digestMail(d, who, who.name, favMap.get(who.id) || [], key);
    if (m) mails.push({ who, mail: { to: who.email, ...m, tags: [{ name: "tipo", value: "resumo" }] } });
  }
  const res = await sendBatch(mails.map((x) => x.mail));
  let ok = 0;
  for (let i = 0; i < mails.length; i++) {
    if (onlyEmail) { if (res[i].id) ok++; continue; }
    await log("resumo", mails[i].who.id, key, res[i].id ? "enviado" : "erro", res[i].id || null, res[i].error || null);
    if (res[i].id) ok++;
  }
  return { enviados: ok, falhas: mails.length - ok, semana: key };
}

// ---------------------------------------------------------------------------
// 3) Metas: alerta no dia 20 e fechamento no dia 1
// ---------------------------------------------------------------------------
async function buildGoals(mode: "alerta" | "fechamento") {
  const today = brToday();
  const ref = mode === "fechamento" ? new Date(today.getFullYear(), today.getMonth() - 1, 1) : new Date(today.getFullYear(), today.getMonth(), 1);
  const endExcl = mode === "fechamento" ? new Date(today.getFullYear(), today.getMonth(), 1) : addDays(today, 1);
  const daysIn = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
  const elapsed = mode === "fechamento" ? daysIn : today.getDate();
  const [stats, goals] = await Promise.all([
    rpc("emails_period_stats", { p_from: iso(ref), p_to: iso(endExcl) }),
    db("team_goals?select=metric,monthly_target&active=eq.true"),
  ]);
  const rows = (goals || []).map((g: any) => {
    const done = goalValue(stats, g.metric);
    const projected = Math.round((done / Math.max(1, elapsed)) * daysIn);
    return { ...g, label: GOAL_LABEL[g.metric] || g.metric, done, projected, hit: done >= g.monthly_target, risk: projected < g.monthly_target };
  });
  const mes = MESES[ref.getMonth()];
  const hits = rows.filter((r: any) => r.hit), misses = rows.filter((r: any) => !r.hit);
  let title: string, subject: string, intro: string, color: string;
  if (mode === "fechamento") {
    color = misses.length ? C.azul : C.verde;
    title = misses.length ? `Metas de ${mes}: ${hits.length} de ${rows.length} batidas` : `Todas as metas de ${mes} batidas!`;
    subject = misses.length ? `Fechamento de ${mes}: ${hits.length}/${rows.length} metas batidas` : `Todas as metas de ${mes} foram batidas`;
    intro = hits.length ? `Batidas: ${hits.map((r: any) => r.label.toLowerCase()).join(", ")}.` : "Nenhuma meta foi batida este mês.";
  } else {
    const risk = rows.filter((r: any) => !r.hit && r.risk);
    color = risk.length ? C.rosa : C.verde;
    title = risk.length ? `${risk.length} ${risk.length > 1 ? "metas em risco" : "meta em risco"} em ${mes}` : `Metas de ${mes} no ritmo certo`;
    subject = risk.length ? `Atenção: ${risk.map((r: any) => r.label.toLowerCase()).join(", ")} abaixo do ritmo` : `Metas de ${mes} no ritmo certo`;
    intro = `Faltam ${daysIn - today.getDate()} dias para fechar o mês. A projeção considera o ritmo até hoje.`;
  }
  const ideas: Record<string, string> = {
    adocoes: "Destaque 3 animais por semana nas redes com foto e história, e responda pedidos em até 48 h.",
    animais_publicados: "Convide ONGs parceiras a publicar e ofereça ajuda com fotos e textos.",
    cadastros: "Use o QR code do cartão em feiras e petshops parceiros e peça cadastro no pós-feira.",
    visitas: "Publique um artigo útil no blog e compartilhe o link da página /links no Instagram.",
  };
  const body = `
    ${rows.map((r: any) => bar(r.label, r.done, r.monthly_target, mode === "alerta" ? r.projected : undefined)).join("")}
    ${misses.length ? h2(mode === "fechamento" ? "Para o próximo mês" : "O que fazer agora") + `<ul style="margin:0;padding-left:18px">${misses.map((r: any) => `<li style="font-size:15px;line-height:1.6;margin:0 0 6px"><b>${esc(r.label)}:</b> ${esc(ideas[r.metric] || "")}</li>`).join("")}</ul>` : ""}
    ${btn(`${SITE}/equipe#metas`, "Ver e ajustar metas", C.preto)}`;
  const html = layout({ preheader: intro, color, kicker: mode === "fechamento" ? "Fechamento do mês" : "Acompanhamento de metas", title, intro: esc(intro), body, footer: "Você recebe este aviso porque é administrador do Meu Amigo pra Vida." });
  const text = rows.map((r: any) => `${r.label}: ${r.done}/${r.monthly_target}${r.hit ? " (batida)" : ""}`).join("\n");
  return { subject, html, text, key: `${mode}-${iso(ref).slice(0, 7)}`, rows, mes };
}

async function communityCelebration(adocoes: number, mes: string, key: string) {
  const people = await recipients();
  const done = await db(`email_log?select=user_id&kind=eq.comemoracao&period_key=eq.${key}`);
  const sent = new Set((done || []).map((x: any) => x.user_id));
  const utm = `utm_source=email&utm_medium=email&utm_campaign=comemoracao-${key}`;
  const mails: { who: any; mail: Mail }[] = people.filter((x: any) => !sent.has(x.id)).map((who: any) => {
    const unsub = `${FN_URL}?acao=sair&t=${who.token}`;
    const body = `${p(`${who.name ? `Oi, ${esc(who.name)}! ` : ""}Em ${mes}, <b>${num(adocoes)} cães e gatos</b> saíram das ONGs e protetores para um lar de verdade pelo Meu Amigo pra Vida. Batemos a meta do mês, e isso só aconteceu porque gente como você adotou, compartilhou e apoiou.`)}
      ${p("Ainda tem muito amigo esperando. Um compartilhamento pode ser o começo de outra história.")}
      ${btn(`${SITE}/adote?${utm}`, "Conhecer quem espera")}`;
    return { who, mail: { to: who.email, unsub, subject: `${num(adocoes)} adoções em ${mes}: batemos a meta!`, text: `${adocoes} adoções em ${mes}. Obrigado! ${SITE}/adote`, tags: [{ name: "tipo", value: "comemoracao" }],
      html: layout({ preheader: `${adocoes} cães e gatos ganharam um lar em ${mes}.`, color: C.verde, kicker: "Meta batida", title: `${num(adocoes)} amigos ganharam um lar`, body,
        footer: `Você recebe porque aceitou receber novidades. <a href="${unsub}" style="color:${C.cinza}">Não quero mais receber</a>` }) } };
  });
  const res = await sendBatch(mails.map((x) => x.mail));
  for (let i = 0; i < mails.length; i++) await log("comemoracao", mails[i].who.id, key, res[i].id ? "enviado" : "erro", res[i].id || null, res[i].error || null);
  return res.filter((r) => r.id).length;
}

// ---------------------------------------------------------------------------
// Autorização
// ---------------------------------------------------------------------------
async function caller(req: Request): Promise<{ cron: boolean; admin?: { id: string; email: string; name: string } }> {
  const secret = req.headers.get("x-cron-secret");
  if (secret && (await rpc("emails_check_secret", { p_secret: secret })) === true) return { cron: true };
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return { cron: false };
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
  if (!u.ok) return { cron: false };
  const user = await u.json();
  const role = await db(`user_roles?select=role&user_id=eq.${user.id}&role=eq.admin`);
  if (!role?.length) return { cron: false };
  const prof = (await db(`profiles?select=display_name,full_name,email&id=eq.${user.id}`))?.[0] || {};
  return { cron: false, admin: { id: user.id, email: prof.email || user.email, name: (prof.display_name || prof.full_name || "").split(" ")[0] } };
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

// ---------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const acao = url.searchParams.get("acao") || "";

  try {
    // Descadastro: público, pelo token do link
    if (acao === "sair") {
      const t = url.searchParams.get("t") || "";
      const ok = /^[0-9a-f-]{36}$/i.test(t) ? await rpc("email_unsubscribe", { p_token: t }) : false;
      if (req.method === "POST") return new Response(ok ? "ok" : "token inválido", { status: ok ? 200 : 400, headers: CORS });
      return Response.redirect(`${SITE}/descadastro?${ok ? "ok=1" : "erro=1"}`, 303);
    }

    const who = await caller(req);
    if (!who.cron && !who.admin) return json({ error: "não autorizado" }, 401);

    if (acao === "previa" || acao === "teste") {
      if (acao === "teste" && !who.admin) return json({ error: "só para admins" }, 403);
      const tipo = url.searchParams.get("tipo") || "relatorio";
      let mail: { subject: string; html: string; text: string } | null = null;
      if (tipo === "relatorio") mail = await buildReport(true);
      else if (tipo === "metas-alerta" || tipo === "metas-fechamento") mail = await buildGoals(tipo === "metas-alerta" ? "alerta" : "fechamento");
      else if (tipo === "resumo") {
        const d = await digestData();
        // na prévia, usa os animais disponíveis mais recentes se a semana não teve novidades
        if (!d.novos.length) d.novos = (await db("animals?select=id,name,slug,species,sex,size,age_group,city,state,is_urgent,approved_at,animal_photos(storage_path,is_cover,position)&status=eq.disponivel&order=approved_at.desc&limit=4")) || [];
        mail = digestMail(d, { species: ["cao", "gato"], state: null, token: "previa" }, who.admin?.name || "", [], "previa");
      }
      if (!mail) return json({ error: "nada para mostrar" }, 404);
      if (acao === "previa") return json({ subject: mail.subject, html: mail.html });
      const r = await sendOne({ to: who.admin!.email, subject: `[Teste] ${mail.subject}`, html: mail.html, text: mail.text });
      return r.id ? json({ ok: true, para: who.admin!.email }) : json({ error: r.error }, 502);
    }

    if (acao === "relatorio") {
      const m = await buildReport(!who.cron);
      const admins = await adminEmails();
      const res = await Promise.all(admins.map((a) => sendOne({ to: a.email, subject: m.subject, html: m.html, text: m.text, tags: [{ name: "tipo", value: "relatorio" }] })));
      for (let i = 0; i < admins.length; i++) await log("relatorio", admins[i].id, m.key, res[i].id ? "enviado" : "erro", res[i].id || null, res[i].error || null);
      return json({ enviados: res.filter((r) => r.id).length, erros: res.filter((r) => r.error).map((r) => r.error) });
    }

    if (acao === "resumo") return json(await runDigest());

    if (acao === "metas-alerta" || acao === "metas-fechamento") {
      const mode = acao === "metas-alerta" ? "alerta" : "fechamento";
      const m = await buildGoals(mode);
      const admins = await adminEmails();
      const res = await Promise.all(admins.map((a) => sendOne({ to: a.email, subject: m.subject, html: m.html, text: m.text, tags: [{ name: "tipo", value: acao }] })));
      for (let i = 0; i < admins.length; i++) await log(acao, admins[i].id, m.key, res[i].id ? "enviado" : "erro", res[i].id || null, res[i].error || null);
      let comunidade = 0;
      const adoc = m.rows.find((r: any) => r.metric === "adocoes");
      if (mode === "fechamento" && adoc?.hit && who.cron) comunidade = await communityCelebration(adoc.done, m.mes, m.key);
      return json({ enviados: res.filter((r) => r.id).length, comunidade, erros: res.filter((r) => r.error).map((r) => r.error) });
    }

    return json({ error: "ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
