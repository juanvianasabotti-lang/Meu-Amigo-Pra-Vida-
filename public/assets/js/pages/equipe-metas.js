// =============================================================================
// Painel da equipe · metas do mês e e-mails automáticos.
// Todos da equipe veem as metas; só administradores mudam metas, veem prévias
// e enviam testes. O banco e a função de e-mail também conferem isso.
// =============================================================================
import sb from "../sb.js";
import { CONFIG } from "../config.js";
import { $, $$, esc, toast, withLoading } from "../ui.js";

const LABEL = { adocoes: "Adoções", animais_publicados: "Animais publicados", cadastros: "Novos cadastros", visitas: "Visitas ao site" };
const MAILS = [
  { tipo: "relatorio", nome: "Relatório semanal da equipe", quando: "Toda segunda, 8h, para os administradores" },
  { tipo: "resumo", nome: "Resumo semanal de animais", quando: "Toda quinta, 10h, para quem autorizou novidades" },
  { tipo: "metas-alerta", nome: "Alerta de metas em risco", quando: "Dia 20 de cada mês, para os administradores" },
  { tipo: "metas-fechamento", nome: "Fechamento das metas do mês", quando: "Dia 1 de cada mês; se a meta de adoções for batida, a comunidade recebe uma comemoração" },
];
const FN = `${CONFIG.SUPABASE_URL}/functions/v1/emails`;

async function callFn(acao, tipo) {
  const token = await sb.auth.getAccessToken();
  const r = await fetch(`${FN}?acao=${acao}&tipo=${tipo}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: CONFIG.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: "{}" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}

export async function metasPanel(el, { admin, month }) {
  const { data: goals } = await sb.from("team_goals").select("metric,monthly_target,active").order("metric");
  const rows = (goals || []).filter((g) => g.active);
  const now = new Date();
  const daysIn = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const bars = rows.map((g) => {
    const done = Number(month?.[g.metric] ?? 0);
    const proj = Math.round((done / Math.max(1, now.getDate())) * daysIn);
    const pct = Math.min(100, Math.round((done / g.monthly_target) * 100));
    const tone = done >= g.monthly_target ? "ok" : proj < g.monthly_target ? "risk" : "on";
    const note = tone === "ok" ? "Meta batida" : tone === "risk" ? `Em risco · projeção ${proj}` : `No ritmo · projeção ${proj}`;
    return `<div class="goal goal-${tone}"><div class="goal-top"><strong>${esc(LABEL[g.metric])}</strong><span>${done} / ${g.monthly_target}</span></div>
      <div class="goal-track" role="progressbar" aria-valuemin="0" aria-valuemax="${g.monthly_target}" aria-valuenow="${done}" aria-label="${esc(LABEL[g.metric])}"><span style="width:${Math.max(2, pct)}%"></span></div>
      <small>${esc(note)}</small></div>`;
  }).join("");

  el.innerHTML = `<div class="team-card"><div class="team-card-head"><h2>Metas de ${now.toLocaleDateString("pt-BR", { month: "long" })}</h2></div>
    <div class="goals">${bars || '<p class="muted">Nenhuma meta ativa.</p>'}</div>
    ${admin ? `<details class="goal-edit"><summary>Ajustar metas mensais</summary>
      <form class="form" data-goals novalidate><div class="form-row">${rows.map((g) => `<div class="field"><label for="g-${g.metric}">${esc(LABEL[g.metric])} por mês</label><input class="input" id="g-${g.metric}" name="${g.metric}" type="number" min="1" step="1" value="${g.monthly_target}"></div>`).join("")}</div>
      <button class="btn btn-sm btn-azul" type="submit">Salvar metas</button></form></details>` : ""}
  </div>
  ${admin ? `<div class="team-card mt-3"><div class="team-card-head"><h2>E-mails automáticos</h2></div>
    <p class="muted small">Enviados pelo Resend a partir de ola@meuamigopravida.com.br. "Ver prévia" mostra o e-mail com os dados de hoje; "Enviar teste" manda só para você.</p>
    <ul class="mail-list">${MAILS.map((m) => `<li><div><strong>${esc(m.nome)}</strong><small>${esc(m.quando)}</small></div>
      <span class="actions"><button class="btn btn-sm btn-branco" type="button" data-prev="${m.tipo}">Ver prévia</button><button class="btn btn-sm btn-ghost" type="button" data-test="${m.tipo}">Enviar teste</button></span></li>`).join("")}</ul>
    <div class="mail-preview hidden" data-preview><div class="mail-preview-head"><strong data-prev-subject></strong><button class="btn btn-sm btn-branco" type="button" data-prev-close>Fechar</button></div>
      <iframe title="Prévia do e-mail" sandbox="" data-prev-frame></iframe></div>
  </div>` : ""}`;

  if (!admin) return;
  $("[data-goals]", el)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const upd = rows.map((g) => ({ metric: g.metric, monthly_target: Math.max(1, Math.round(Number(form[g.metric].value) || g.monthly_target)), updated_at: new Date().toISOString() }));
    await withLoading($('button[type="submit"]', form), async () => {
      try { await sb.from("team_goals").upsert(upd, { onConflict: "metric", returning: false }); toast("Metas salvas.", "ok"); metasPanel(el, { admin, month }); }
      catch (er) { toast(er.message, "bad"); }
    });
  });
  $$("[data-prev]", el).forEach((b) => b.addEventListener("click", () => withLoading(b, async () => {
    try {
      const j = await callFn("previa", b.dataset.prev);
      $("[data-prev-subject]", el).textContent = `Assunto: ${j.subject}`;
      $("[data-prev-frame]", el).srcdoc = j.html;
      $("[data-preview]", el).classList.remove("hidden");
      $("[data-preview]", el).scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (er) { toast(er.message, "bad", 6000); }
  })));
  $("[data-prev-close]", el).addEventListener("click", () => $("[data-preview]", el).classList.add("hidden"));
  $$("[data-test]", el).forEach((b) => b.addEventListener("click", () => withLoading(b, async () => {
    try { const j = await callFn("teste", b.dataset.test); toast(`Teste enviado para ${j.para}.`, "ok", 6000); }
    catch (er) { toast(/RESEND_API_KEY/.test(er.message) ? "Falta configurar a chave do Resend no Supabase." : er.message, "bad", 7000); }
  })));
}
