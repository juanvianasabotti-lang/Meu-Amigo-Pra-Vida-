// =============================================================================
// Laços · Central de relacionamento
// Conversas de adoção, atendimento, parcerias, convites e necessidades em uma
// caixa só. Cada conversa nasce presa a uma jornada (o "cartão vivo" no topo),
// e os acontecimentos entram na conversa como marcos.
// =============================================================================
import { requireAuth, isStaff } from "../app.js";
import sb from "../sb.js";
import { $, $$, esc, icons, toast, withLoading, confirmDialog, ufOptions, fmtDateTime, timeAgo } from "../ui.js";
import { processImage } from "../image.js";

const root = $("[data-lacos]");
const listEl = $("[data-list]");
const mainEl = $("[data-main]");
const infoEl = $("[data-info]");

let ctx, me, side = "pessoa", staff = false, myOrg = null;
let items = [], space = "tudo", query = "", openKey = null, thread = null;
let listTimer, threadTimer;

const KIND = {
  adocao: { label: "Adoção", color: "laranja" },
  atendimento: { label: "Atendimento", color: "azul" },
  parceria: { label: "Parceria", color: "rosa" },
  necessidade: { label: "Necessidade", color: "amarelo" },
  convite: { label: "Convite", color: "verde" },
};
const ADOCAO_STEPS = [["enviado", "Enviado"], ["em_analise", "Análise"], ["entrevista", "Entrevista"], ["visita", "Visita"], ["aprovado", "Aprovado"], ["concluido", "Em casa"]];
const NEED_STEPS = [["aberta", "Aberta"], ["assumida", "Assumida"], ["concluida", "Entregue"]];
const NEED_CAT = { racao: "Ração", castracao: "Castração", vacina: "Vacina", medicamento: "Medicamento", areia: "Areia", cobertor: "Cobertores", transporte: "Transporte", material: "Material", outro: "Outro" };
const TOPIC = { duvida: "Dúvida", suporte: "Suporte", denuncia: "Denúncia", parceria: "Parceria", imprensa: "Imprensa", privacidade: "Privacidade", outro: "Outro" };
const MOOD = { otimo: "Está ótimo", bem: "Está bem", dificuldade: "Tivemos dificuldade" };
const QUICK = {
  "adocao:responsavel": ["Recebi seu pedido e vou analisar com carinho.", "Pode me contar um pouco da sua rotina?", "Podemos marcar uma conversa por vídeo?", "Seu pedido avançou para a próxima etapa."],
  "adocao:adotante": ["Obrigado pelo retorno!", "Tenho disponibilidade para conversar.", "Posso enviar fotos do espaço onde ele vai ficar."],
  "atendimento:equipe": ["Olá! Já estamos verificando.", "Pode me enviar mais detalhes?", "Resolvido. Se precisar, é só responder aqui."],
  parceria: ["Podemos organizar uma feira de adoção juntos?", "Qual o melhor dia para conversarmos?"],
  necessidade: ["Quando podemos combinar a entrega?", "Entrega realizada!"],
  convite: ["Tenho interesse! Como faço o pedido?", "Agora não posso, obrigado pelo convite."],
};

const img = (path) => (path ? sb.storage.publicUrl("animal-photos", path) : "");
const initials = (s) => String(s || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const isMobile = () => window.matchMedia("(max-width: 900px)").matches;
const rpc = (fn, args = {}) => sb.rpc(fn, args);

// ---------------------------------------------------------------- espaços
function spaces() {
  const s = [["tudo", "Tudo"], ["precisa", "Precisa de você"], ["adocao", "Adoções"]];
  if (side === "pessoa") s.push(["convite", "Convites"], ["lar", "Meu perfil de lar"]);
  if (side !== "pessoa") s.push(["parceria", "Parcerias"], ["necessidade", "Necessidades"]);
  if (side === "ong") s.push(["lares", "Lares disponíveis"], ["minhas-necessidades", "Pedir ajuda"]);
  if (side === "empresa") s.push(["mural", "Mural de necessidades"]);
  if (side !== "pessoa") s.push(["extrato", "Extrato"]);
  s.push(["atendimento", staff ? "Fila de atendimento" : "Falar com a equipe"], ["comunicados", "Comunicados"]);
  return s;
}
const LIST_SPACES = new Set(["tudo", "precisa", "adocao", "convite", "parceria", "necessidade", "atendimento"]);

function renderSpaces() {
  const unread = (k) => items.filter((i) => (k === "tudo" || i.kind === k || (k === "precisa" && i.needs_me)) && i.unread).length;
  $("[data-spaces]").innerHTML = spaces().map(([k, label]) => {
    const n = LIST_SPACES.has(k) ? (k === "precisa" ? items.filter((i) => i.needs_me).length : unread(k)) : 0;
    return `<button type="button" class="space ${space === k ? "on" : ""}" data-space="${k}" aria-pressed="${space === k}">${esc(label)}${n ? `<b>${n}</b>` : ""}</button>`;
  }).join("");
  $$("[data-space]").forEach((b) => b.addEventListener("click", () => setSpace(b.dataset.space)));
}

function setSpace(k) {
  space = k;
  const url = new URL(location.href); url.searchParams.set("e", k); url.searchParams.delete("c"); history.replaceState(null, "", url);
  renderSpaces();
  if (LIST_SPACES.has(k)) { renderList(); if (!isMobile() && !openKey) emptyMain(); }
  else { openKey = null; renderList(); openTool(k); }
}

// ---------------------------------------------------------------- lista
async function loadList() {
  try { items = (await rpc("central_inbox")) || []; } catch (e) { $("[data-summary]").textContent = e.message; return; }
  const precisa = items.filter((i) => i.needs_me).length;
  const sla = items.filter((i) => i.sla_due_at && new Date(i.sla_due_at) - Date.now() < 864e5 && i.status !== "resolvida").length;
  const nome = (ctx.profile.display_name || ctx.profile.full_name || "").split(" ")[0];
  $("[data-summary]").innerHTML = items.length
    ? `${nome ? `Oi, ${esc(nome)}. ` : ""}<strong>${precisa}</strong> ${precisa === 1 ? "conversa precisa" : "conversas precisam"} de você${staff && sla ? ` · <span class="hot">${sla} ${sla === 1 ? "atendimento vence" : "atendimentos vencem"} em 24 h</span>` : ""}.`
    : `${nome ? `Oi, ${esc(nome)}. ` : ""}Nenhuma conversa ainda. Comece pelo botão <strong>+ Nova</strong>.`;
  renderSpaces();
  renderList();
}

function filtered() {
  const q = query.trim().toLowerCase();
  return items.filter((i) => {
    if (space === "precisa" && !i.needs_me) return false;
    if (LIST_SPACES.has(space) && !["tudo", "precisa"].includes(space) && i.kind !== space) return false;
    if (q && !`${i.title} ${i.subtitle} ${i.last_body}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function avatar(i, big = false) {
  const k = KIND[i.kind] || KIND.adocao;
  const src = i.image ? (/^https?:/.test(i.image) ? i.image : img(i.image)) : "";
  return `<span class="lav ${big ? "lav-lg" : ""} ring-${k.color}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<i>${esc(initials(i.title))}</i>`}</span>`;
}

function renderList() {
  if (!LIST_SPACES.has(space)) {
    listEl.innerHTML = `<li class="lacos-hint">Ferramenta aberta ao lado. Toque em <strong>Tudo</strong> para voltar às conversas.</li>`;
    return;
  }
  const list = filtered();
  listEl.innerHTML = list.length ? list.map((i) => {
    const k = KIND[i.kind] || KIND.adocao;
    const late = i.sla_due_at && new Date(i.sla_due_at) < new Date() && i.status !== "resolvida";
    return `<li><button type="button" class="litem ${i.key === openKey ? "on" : ""} ${i.needs_me ? "needs" : ""}" data-key="${esc(i.key)}">
      ${avatar(i)}
      <span class="lbody">
        <span class="lrow"><strong>${esc(i.title)}</strong><time>${esc(timeAgo(i.last_at))}</time></span>
        <span class="lrow"><span class="lsub"><em class="tag tag-${k.color}">${esc(k.label)}</em>${esc(i.subtitle || "")}</span>${i.unread ? `<b class="badge">${i.unread}</b>` : ""}</span>
        <span class="lprev">${late ? `<span class="hot">Prazo vencido · </span>` : ""}${esc(i.last_body || "")}</span>
      </span></button></li>`;
  }).join("") : `<li class="lacos-hint">${space === "precisa" ? "Tudo em dia por aqui." : "Nenhuma conversa neste espaço."}</li>`;
  $$("[data-key]", listEl).forEach((b) => b.addEventListener("click", () => openThread(b.dataset.key)));
}

// ---------------------------------------------------------------- conversa
function emptyMain() {
  mainEl.innerHTML = `<div class="lacos-empty"><span class="lacos-mark lacos-mark-lg" aria-hidden="true"></span><h1>Cada conversa é um laço</h1>
    <p>Pedidos de adoção, parcerias, necessidades das ONGs, convites e o atendimento da equipe ficam juntos aqui, cada um com a sua jornada.</p></div>`;
  infoEl.hidden = true;
  root.classList.remove("in-thread");
}

async function openThread(key, { quiet = false } = {}) {
  openKey = key;
  root.classList.add("in-thread");
  const url = new URL(location.href); url.searchParams.set("c", key); history.replaceState(null, "", url);
  if (!quiet) { mainEl.innerHTML = `<div class="loading-page"><span class="spinner" aria-label="Carregando"></span></div>`; renderList(); }
  try { thread = await rpc("central_thread", { p_key: key, p_mark_read: true }); }
  catch (e) { mainEl.innerHTML = `<div class="lacos-empty"><h1>Não foi possível abrir</h1><p>${esc(e.message)}</p></div>`; return; }
  renderThread(quiet);
  const it = items.find((i) => i.key === key); if (it && it.unread) { it.unread = 0; renderSpaces(); renderList(); }
  clearInterval(threadTimer);
  threadTimer = setInterval(refreshThread, 6000);
}

async function refreshThread() {
  if (!openKey || document.hidden) return;
  try {
    const t = await rpc("central_thread", { p_key: openKey, p_mark_read: true });
    if (JSON.stringify(t.messages) !== JSON.stringify(thread.messages) || JSON.stringify(t.anchor) !== JSON.stringify(thread.anchor)) { thread = t; renderThread(true); }
  } catch { /* tenta de novo */ }
}

function role() {
  const a = thread.anchor || {};
  if (thread.head.kind === "adocao") return `adocao:${a.role}`;
  if (thread.head.kind === "atendimento") return staff ? "atendimento:equipe" : "atendimento";
  return thread.head.kind;
}

function renderThread(keepScroll) {
  const h = thread.head, a = thread.anchor || {};
  const it = items.find((i) => i.key === h.key) || { title: h.title, kind: h.kind, image: a.photo || a.logo };
  const k = KIND[h.kind] || KIND.adocao;
  const box = $(".lmsgs", mainEl);
  const atBottom = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const draft = $("[data-composer] textarea", mainEl)?.value || "";
  mainEl.innerHTML = `
    <header class="lhead">
      <button type="button" class="lback" data-back aria-label="Voltar para a lista">${icons.arrowLeft}</button>
      ${avatar({ ...it, image: it.image || a.photo || a.logo }, true)}
      <div class="lhead-txt"><strong>${esc(h.title)}</strong><small><em class="tag tag-${k.color}">${esc(k.label)}</em>${esc(it.subtitle || (h.members || []).filter((m) => !m.me).map((m) => m.name).join(", "))}</small></div>
      ${h.kind !== "adocao" && h.status !== "arquivada" ? `<button type="button" class="btn btn-sm btn-ghost" data-close-conv>Encerrar</button>` : ""}
    </header>
    ${liveCard()}
    <div class="lmsgs" data-msgs aria-live="polite">${messagesHtml()}${checkinCards()}</div>
    ${h.can_write ? `<form class="lcomposer" data-composer>
      <div class="lquick">${(QUICK[role()] || []).map((q) => `<button type="button" data-quick>${esc(q)}</button>`).join("")}</div>
      <div class="lcomp-row"><label class="sr-only" for="lc-txt">Mensagem</label>
        <textarea id="lc-txt" rows="1" maxlength="4000" placeholder="Escreva uma mensagem" required>${esc(draft)}</textarea>
        <button class="lsend" type="submit" aria-label="Enviar">${icons.arrow}</button></div>
    </form>` : `<p class="lclosed">Esta conversa foi encerrada.</p>`}`;
  const msgs = $("[data-msgs]", mainEl);
  if (!keepScroll || atBottom) msgs.scrollTop = msgs.scrollHeight;
  bindThread();
  renderInfo();
}

function messagesHtml() {
  let lastDay = "";
  return (thread.messages || []).map((m) => {
    const day = new Date(m.at).toLocaleDateString("pt-BR", { day: "2-digit", month: "long" });
    const sep = day !== lastDay ? `<div class="lday"><span>${esc(day)}</span></div>` : "";
    lastDay = day;
    const hora = new Date(m.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    if (m.kind === "sistema") return `${sep}<div class="lmarco"><span>${icons.check}${esc(m.body)}</span></div>`;
    if (m.kind === "cartao") return `${sep}<div class="lcard-msg">${icons.heart}<div><strong>${esc(m.body)}</strong>${m.payload?.animal_slug ? `<a href="/adote/${esc(m.payload.animal_slug)}" target="_blank" rel="noopener">Ver o perfil completo</a>` : ""}</div></div>`;
    return `${sep}<div class="lmsg ${m.mine ? "me" : ""}">${!m.mine ? `<span class="lwho">${esc(m.name || "")}${m.team ? ` <em>Equipe</em>` : ""}</span>` : ""}<p>${esc(m.body)}</p><time>${esc(hora)}${m.mine && thread.head.kind === "adocao" ? `<i class="tick ${m.read ? "read" : ""}" aria-label="${m.read ? "Lida" : "Enviada"}">✓✓</i>` : ""}</time></div>`;
  }).join("") || `<div class="lmarco"><span>Nenhuma mensagem ainda. Diga olá.</span></div>`;
}

// ---- cartão vivo: a jornada presa à conversa
function steps(list, current) {
  const idx = list.findIndex(([k]) => k === current);
  return `<ol class="ljourney">${list.map(([k, label], i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}"><span></span>${esc(label)}</li>`).join("")}</ol>`;
}

function liveCard() {
  const a = thread.anchor || {};
  if (a.type === "adoption") {
    const fim = ["recusado", "cancelado"].includes(a.status);
    return `<section class="llive">
      <div class="llive-top">${a.photo ? `<img src="${esc(img(a.photo))}" alt="">` : ""}<div><strong>${esc(a.name)}</strong><small>${esc([a.city, a.state].filter(Boolean).join("-"))} · <a href="/adote/${esc(a.slug)}" target="_blank" rel="noopener">ver perfil</a>${a.role === "responsavel" ? ` · <a href="/painel#pedidos">gerenciar pedido</a>` : ""}</small></div></div>
      ${fim ? `<p class="llive-end">Pedido ${a.status === "recusado" ? "não aprovado" : "cancelado"}.</p>` : steps(ADOCAO_STEPS, a.status)}
      ${a.checkins?.length ? `<div class="lchecks">${a.checkins.map((c) => `<span class="${c.answered_at ? "ok" : "due"}">${c.day} dias ${c.answered_at ? "✓" : "· aguardando"}</span>`).join("")}</div>` : ""}
    </section>`;
  }
  if (a.type === "need") {
    return `<section class="llive llive-amarelo"><div class="llive-top"><span class="lneed-ico">${icons.gift}</span><div><strong>${esc(a.title)}</strong>
      <small>${esc(NEED_CAT[a.category] || "")}${a.quantity ? ` · ${esc(a.quantity)} ${esc(a.unit || "")}` : ""} · ${esc(a.org || "")}${a.pledged ? ` ← ${esc(a.pledged)}` : ""}</small></div></div>
      ${a.status === "cancelada" ? `<p class="llive-end">Necessidade cancelada.</p>` : steps(NEED_STEPS, a.status)}
      ${a.owner && a.status === "assumida" ? `<form class="lneed-done" data-need-done><input class="input" name="proof" maxlength="400" placeholder="Como foi a entrega? (opcional)"><button class="btn btn-sm btn-azul" type="submit">Confirmar recebimento</button></form>` : ""}
    </section>`;
  }
  if (a.type === "ticket") {
    const total = new Date(a.sla_due_at) - new Date(a.created_at || Date.now());
    const left = new Date(a.sla_due_at) - Date.now();
    const pct = a.first_response_at || a.status === "resolvida" ? 100 : Math.max(0, Math.min(100, 100 - (left / Math.max(1, total)) * 100));
    const late = left < 0 && !a.first_response_at;
    return `<section class="llive llive-azul">
      <div class="lticket"><span><em class="tag tag-azul">${esc(TOPIC[a.topic] || "Atendimento")}</em> Prioridade ${esc(a.priority)}</span>
        <span>${a.first_response_at ? "Respondido" : late ? `<b class="hot">Prazo vencido</b>` : `Responder até ${esc(fmtDateTime(a.sla_due_at))}`}</span></div>
      <div class="lsla ${late ? "late" : ""}"><span style="width:${pct}%"></span></div>
      ${a.staff ? `<div class="lticket-ctl">
        <label>Status <select class="select" data-t-status>${["aberta", "aguardando", "resolvida"].map((s) => `<option value="${s}" ${a.status === s ? "selected" : ""}>${{ aberta: "Aberto", aguardando: "Aguardando resposta", resolvida: "Resolvido" }[s]}</option>`).join("")}</select></label>
        <label>Prioridade <select class="select" data-t-prio>${["baixa", "normal", "alta", "urgente"].map((s) => `<option ${a.priority === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <button type="button" class="btn btn-sm btn-branco" data-t-assign>${a.assigned_name ? `Com ${esc(a.assigned_name)}` : "Assumir"}</button></div>` : `<p class="small muted" style="margin:6px 0 0">${a.assigned_name ? `Em atendimento com ${esc(a.assigned_name)}.` : "Na fila da equipe."}</p>`}
    </section>`;
  }
  if (a.type === "animal") {
    return `<section class="llive llive-verde"><div class="llive-top">${a.photo ? `<img src="${esc(img(a.photo))}" alt="">` : ""}<div><strong>${esc(a.name)}</strong>
      <small>${esc([a.city, a.state].filter(Boolean).join("-"))} · <a href="/adote/${esc(a.slug)}" target="_blank" rel="noopener">ver perfil</a> · <a href="/adotar/${esc(a.slug)}">quero adotar</a></small></div></div></section>`;
  }
  if (a.type === "org") return `<section class="llive llive-rosa"><div class="llive-top">${a.logo ? `<img src="${esc(a.logo)}" alt="">` : ""}<div><strong>${esc(a.name)}</strong><small>${trustInline(a.trust)}</small></div></div></section>`;
  return "";
}

function checkinCards() {
  const a = thread.anchor || {};
  if (a.type !== "adoption" || !a.checkins?.length) return "";
  return a.checkins.map((c) => {
    if (c.answered_at) {
      return `<div class="lcheck-done"><strong>Notícias de ${c.day} dias</strong> · ${esc(MOOD[c.mood] || "")}
        ${c.photo ? `<img src="${esc(sb.storage.publicUrl("checkin-photos", c.photo))}" alt="Foto enviada pela família" loading="lazy">` : ""}${c.message ? `<p>${esc(c.message)}</p>` : ""}</div>`;
    }
    if (a.role !== "adotante" || new Date(c.due_at) > new Date()) return a.role === "responsavel" && new Date(c.due_at) <= new Date() ? `<div class="lmarco"><span>${icons.clock}Acompanhamento de ${c.day} dias pedido à família</span></div>` : "";
    return `<form class="lcheck" data-checkin="${esc(c.id)}">
      <strong>Como está ${esc(a.name)} depois de ${c.day} dias?</strong>
      <div class="lmoods">${Object.entries(MOOD).map(([k, v]) => `<label><input type="radio" name="mood" value="${k}" required> ${esc(v)}</label>`).join("")}</div>
      <textarea class="textarea" name="message" maxlength="1000" rows="2" placeholder="Conte uma novidade (opcional)"></textarea>
      <label class="btn btn-sm btn-branco">${icons.camera} Foto (opcional)<input type="file" accept="image/*" class="sr-only" name="photo"></label>
      <button class="btn btn-sm btn-laranja" type="submit">Enviar notícias</button></form>`;
  }).join("");
}

function trustInline(t) {
  if (!t) return "Organização verificada";
  return t.level === "em_formacao" ? "Índice de confiança em formação" : `Índice de confiança <b>${t.score}</b>/100`;
}

function trustRing(t, name) {
  if (!t) return "";
  const s = t.level === "em_formacao" ? null : t.score;
  const deg = Math.round(((s ?? 0) / 100) * 360);
  const rows = [
    ["Tempo de resposta", t.response_hours != null ? `${t.response_hours} h` : "sem dados"],
    ["Adoções concluídas", `${t.adoptions} de ${t.applications} pedidos`],
    ["Acompanhamento pós-adoção", t.followups_due ? `${t.followups_done} de ${t.followups_due}` : "sem dados"],
    ["Necessidades atendidas", String(t.needs_done ?? 0)],
    ["Tempo na plataforma", `${t.months ?? 0} meses`],
  ];
  return `<div class="ltrust"><div class="lring" style="--deg:${deg}deg"><span>${s ?? "—"}</span></div>
    <div><strong>Índice de confiança</strong><small>${esc(name || "")}${s == null ? " · em formação (menos de 3 pedidos)" : ""}</small></div></div>
    <dl class="ltrust-rows">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    <p class="small muted">Calculado só com o que acontece na plataforma. Não dá para comprar pontos.</p>`;
}

function renderInfo() {
  const a = thread.anchor || {}, h = thread.head;
  const trust = a.trust || a.org?.trust;
  const name = a.type === "org" ? a.name : a.org?.name;
  infoEl.hidden = false;
  infoEl.innerHTML = `<h2>Sobre este laço</h2>
    ${trust ? trustRing(trust, name) : ""}
    ${h.members?.length ? `<h3>Pessoas</h3><ul class="lpeople">${h.members.map((m) => `<li><span class="lav lav-sm"><i>${esc(initials(m.name))}</i></span>${esc(m.name)}${m.me ? " (você)" : ""}${m.role === "equipe" ? ` <em class="tag tag-azul">Equipe</em>` : ""}</li>`).join("")}</ul>` : ""}
    <h3>Segurança</h3><p class="small">Nunca peça nem envie dinheiro pela adoção. Telefone e endereço só quando você quiser. Algo estranho? <a href="#" data-report>Fale com a equipe</a>.</p>`;
  $("[data-report]", infoEl)?.addEventListener("click", (e) => { e.preventDefault(); newTicket("denuncia", `Sobre a conversa: ${h.title}`); });
}

function bindThread() {
  $("[data-back]", mainEl)?.addEventListener("click", () => { openKey = null; clearInterval(threadTimer); const u = new URL(location.href); u.searchParams.delete("c"); history.replaceState(null, "", u); emptyMain(); renderList(); });
  const form = $("[data-composer]", mainEl);
  if (form) {
    const ta = $("textarea", form);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
    ta.addEventListener("input", grow); grow();
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !isMobile()) { e.preventDefault(); form.requestSubmit(); } });
    $$("[data-quick]", form).forEach((b) => b.addEventListener("click", () => { ta.value = b.textContent; ta.focus(); grow(); }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = ta.value.trim(); if (!body) return;
      ta.disabled = true;
      try { await rpc("central_send", { p_key: openKey, p_body: body }); ta.value = ""; await refreshThreadNow(); loadList(); }
      catch (er) { toast(er.message, "bad"); }
      ta.disabled = false; ta.focus();
    });
  }
  $("[data-close-conv]", mainEl)?.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Encerrar conversa?", message: "Ela sai da sua lista e ninguém poderá mais escrever nela.", confirmText: "Encerrar" }))) return;
    try { await rpc("central_close", { p_key: openKey }); toast("Conversa encerrada.", "ok"); openKey = null; emptyMain(); loadList(); } catch (er) { toast(er.message, "bad"); }
  });
  const ticket = (args) => rpc("central_ticket_update", { p_key: openKey, p_status: null, p_priority: null, p_assign_me: null, ...args }).then(refreshThreadNow).then(loadList).catch((er) => toast(er.message, "bad"));
  $("[data-t-status]", mainEl)?.addEventListener("change", (e) => ticket({ p_status: e.target.value }));
  $("[data-t-prio]", mainEl)?.addEventListener("change", (e) => ticket({ p_priority: e.target.value }));
  $("[data-t-assign]", mainEl)?.addEventListener("click", () => ticket({ p_assign_me: true }));
  $("[data-need-done]", mainEl)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await rpc("central_need_done", { p_need: thread.anchor.id, p_proof: e.currentTarget.proof.value }); toast("Recebimento confirmado. Obrigado!", "ok"); refreshThreadNow(); } catch (er) { toast(er.message, "bad"); }
  });
  $$("[data-checkin]", mainEl).forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', f);
    await withLoading(btn, async () => {
      try {
        let path = null;
        const file = f.photo.files?.[0];
        if (file) {
          const blob = await processImage(file, { aspect: 1, width: 1080, title: "Ajuste a foto" });
          if (blob) { path = `${me}/${Date.now()}.webp`; await sb.storage.upload("checkin-photos", path, blob, { contentType: blob.type || "image/webp" }); }
        }
        await rpc("central_checkin_answer", { p_checkin: f.dataset.checkin, p_mood: f.mood.value, p_message: f.message.value, p_photo: path });
        toast("Obrigado pelas notícias!", "ok"); refreshThreadNow(); loadList();
      } catch (er) { toast(er.message, "bad"); }
    });
  }));
}

async function refreshThreadNow() {
  try { thread = await rpc("central_thread", { p_key: openKey, p_mark_read: true }); renderThread(false); } catch { /* ignora */ }
}

// ---------------------------------------------------------------- ferramentas (espaços sem chat)
function toolFrame(title, lead, body) {
  root.classList.add("in-thread");
  infoEl.hidden = true;
  clearInterval(threadTimer);
  mainEl.innerHTML = `<header class="lhead"><button type="button" class="lback" data-back aria-label="Voltar">${icons.arrowLeft}</button><div class="lhead-txt"><strong>${esc(title)}</strong><small>${esc(lead)}</small></div></header>
    <div class="ltool">${body}</div>`;
  $("[data-back]", mainEl).addEventListener("click", () => setSpace("tudo"));
}

function openTool(k) {
  ({ lar: toolLar, lares: toolLares, "minhas-necessidades": toolNeeds, mural: toolMural, extrato: toolExtrato, comunicados: toolComunicados })[k]?.();
}

// ---- perfil de lar (pessoa)
async function toolLar() {
  let h = null;
  try { ({ data: h } = await sb.from("home_profiles").select("*").eq("user_id", me).maybeSingle()); } catch { /* sem perfil */ }
  const chk = (arr, v) => (arr || []).includes(v) ? "checked" : "";
  toolFrame("Meu perfil de lar", "Adoção ao contrário: ONGs verificadas encontram você", `
    <div class="ltool-intro"><p><strong>Em vez de procurar sozinho, deixe o animal certo encontrar você.</strong> Conte como é sua casa e sua rotina. ONGs e protetores verificados veem só seu primeiro nome, cidade e o que você escrever aqui, e podem convidar você para conhecer um animal que combine. Seu telefone, e-mail e endereço nunca aparecem.</p></div>
    <form class="form ltool-form" data-home novalidate>
      <label class="check"><input type="checkbox" name="active" ${!h || h.active ? "checked" : ""}> Meu perfil de lar está visível para ONGs verificadas</label>
      <fieldset class="field"><legend class="label">Quero adotar</legend><label class="check"><input type="checkbox" name="sp_cao" ${!h || chk(h.species, "cao") ? "checked" : ""}> Cão</label><label class="check"><input type="checkbox" name="sp_gato" ${!h || chk(h.species, "gato") ? "checked" : ""}> Gato</label></fieldset>
      <fieldset class="field"><legend class="label">Porte</legend>${["pequeno", "medio", "grande"].map((v) => `<label class="check"><input type="checkbox" name="sz_${v}" ${!h || chk(h.sizes, v) ? "checked" : ""}> ${{ pequeno: "Pequeno", medio: "Médio", grande: "Grande" }[v]}</label>`).join("")}</fieldset>
      <fieldset class="field"><legend class="label">Idade</legend>${["filhote", "adulto", "idoso"].map((v) => `<label class="check"><input type="checkbox" name="ag_${v}" ${!h || chk(h.ages, v) ? "checked" : ""}> ${{ filhote: "Filhote", adulto: "Adulto", idoso: "Idoso" }[v]}</label>`).join("")}</fieldset>
      <div class="form-row"><div class="field"><label for="hl-house">Moradia</label><select class="select" id="hl-house" name="housing"><option value="">Selecione</option>${[["casa", "Casa"], ["apartamento", "Apartamento"], ["chacara_sitio", "Chácara ou sítio"], ["outro", "Outro"]].map(([v, l]) => `<option value="${v}" ${h?.housing === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label for="hl-h">Horas sozinho por dia</label><input class="input" id="hl-h" name="hours_alone" type="number" min="0" max="24" value="${h?.hours_alone ?? ""}"></div></div>
      <label class="check"><input type="checkbox" name="has_yard" ${h?.has_yard ? "checked" : ""}> Tenho quintal</label>
      <label class="check"><input type="checkbox" name="window_screens" ${h?.window_screens ? "checked" : ""}> Tenho telas nas janelas</label>
      <label class="check"><input type="checkbox" name="kids" ${h?.kids ? "checked" : ""}> Moram crianças comigo</label>
      <div class="field"><label for="hl-pets">Outros animais em casa</label><input class="input" id="hl-pets" name="other_pets" maxlength="200" value="${esc(h?.other_pets || "")}" placeholder="Ex.: uma gata de 3 anos, castrada"></div>
      <div class="form-row"><div class="field"><label for="hl-city">Cidade</label><input class="input" id="hl-city" name="city" maxlength="80" value="${esc(h?.city || ctx.profile.city || "")}"></div>
        <div class="field"><label for="hl-uf">UF</label><select class="select" id="hl-uf" name="state">${ufOptions(h?.state || ctx.profile.state || "")}</select></div></div>
      <div class="field"><label for="hl-about">Sobre o lar que você oferece</label><textarea class="textarea" id="hl-about" name="about" maxlength="600" rows="4" placeholder="Rotina, quem mora com você, por que quer adotar">${esc(h?.about || "")}</textarea></div>
      <div class="flex gap-1 wrap"><button class="btn btn-laranja" type="submit">${h ? "Salvar perfil" : "Criar meu perfil de lar"}</button>${h ? `<button class="btn btn-ghost" type="button" data-home-del>Apagar perfil</button>` : ""}</div>
      <p class="small muted">Ao salvar, você autoriza que ONGs e protetores verificados vejam estas informações para convidar você. Você pode esconder ou apagar quando quiser (LGPD).</p>
    </form>`);
  const f = $("[data-home]", mainEl);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pick = (pre, vals) => vals.filter((v) => f[`${pre}_${v}`].checked);
    const row = { user_id: me, active: f.active.checked, species: pick("sp", ["cao", "gato"]), sizes: pick("sz", ["pequeno", "medio", "grande"]), ages: pick("ag", ["filhote", "adulto", "idoso"]),
      housing: f.housing.value || null, hours_alone: f.hours_alone.value === "" ? null : Number(f.hours_alone.value), has_yard: f.has_yard.checked, window_screens: f.window_screens.checked,
      kids: f.kids.checked, other_pets: f.other_pets.value.trim() || null, city: f.city.value.trim() || null, state: f.state.value || null, about: f.about.value.trim() || null, updated_at: new Date().toISOString() };
    if (!row.species.length || !row.sizes.length || !row.ages.length) { toast("Marque ao menos uma opção em espécie, porte e idade.", "bad"); return; }
    await withLoading($('button[type="submit"]', f), async () => {
      try { await sb.from("home_profiles").upsert(row, { onConflict: "user_id", returning: false }); toast("Perfil de lar salvo. Agora as ONGs podem encontrar você.", "ok"); toolLar(); }
      catch (er) { toast(er.message, "bad"); }
    });
  });
  $("[data-home-del]", mainEl)?.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Apagar perfil de lar?", message: "As ONGs deixam de ver seu perfil. Convites já recebidos continuam na central.", confirmText: "Apagar", danger: true }))) return;
    try { await sb.from("home_profiles").delete().eq("user_id", me); toast("Perfil apagado.", "ok"); toolLar(); } catch (er) { toast(er.message, "bad"); }
  });
}

// ---- lares disponíveis (ONG)
async function toolLares(filters = {}) {
  toolFrame("Lares disponíveis", "Pessoas que querem adotar e abriram o perfil para ONGs", `
    <form class="lfilters" data-lf><select class="select" name="state" aria-label="Estado">${ufOptions(filters.state || "").replace('<option value="">UF</option>', '<option value="">Todo o Brasil</option>')}</select>
      <select class="select" name="species" aria-label="Espécie"><option value="">Cães e gatos</option><option value="cao" ${filters.species === "cao" ? "selected" : ""}>Cães</option><option value="gato" ${filters.species === "gato" ? "selected" : ""}>Gatos</option></select>
      <button class="btn btn-sm btn-azul" type="submit">Filtrar</button></form>
    <div class="lgrid" data-homes><div class="loading-page"><span class="spinner"></span></div></div>`);
  $("[data-lf]", mainEl).addEventListener("submit", (e) => { e.preventDefault(); toolLares({ state: e.currentTarget.state.value, species: e.currentTarget.species.value }); });
  let homes = [], animals = [];
  try {
    [homes, { data: animals }] = await Promise.all([
      rpc("homes_search", { p_state: filters.state || null, p_species: filters.species || null }),
      sb.from("animals").select("id,name,species").eq("owner_id", me).eq("status", "disponivel").order("name"),
    ]);
  } catch (er) { $("[data-homes]", mainEl).innerHTML = `<p>${esc(er.message)}</p>`; return; }
  const H = { casa: "Casa", apartamento: "Apartamento", chacara_sitio: "Chácara/sítio", outro: "Outro" };
  $("[data-homes]", mainEl).innerHTML = homes.length ? homes.map((h) => `<article class="lhome">
      <header><span class="lav"><i>${esc(initials(h.first_name))}</i></span><div><strong>${esc(h.first_name)}</strong><small>${esc([h.city, h.state].filter(Boolean).join("-"))}</small></div></header>
      <p class="lhome-tags">${(h.species || []).map((s) => (s === "cao" ? "Cão" : "Gato")).join(" ou ")} · ${(h.sizes || []).join(", ")} · ${(h.ages || []).join(", ")}</p>
      <ul>${h.housing ? `<li>${esc(H[h.housing])}${h.has_yard ? " com quintal" : ""}</li>` : ""}${h.window_screens ? "<li>Janelas com tela</li>" : ""}${h.kids ? "<li>Crianças em casa</li>" : ""}${h.hours_alone != null ? `<li>${h.hours_alone} h sozinho por dia</li>` : ""}${h.other_pets ? `<li>${esc(h.other_pets)}</li>` : ""}</ul>
      ${h.about ? `<p>${esc(h.about)}</p>` : ""}
      ${h.invited ? `<p class="small muted">Você já convidou este lar.</p>` : animals?.length ? `<form class="linvite" data-invite="${esc(h.public_id)}"><select class="select" name="animal" aria-label="Animal">${animals.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select>
        <textarea class="textarea" name="body" rows="2" maxlength="600" required>Oi, ${esc(h.first_name)}! Vi seu perfil de lar e acho que vocês combinam. Quer conhecer?</textarea><button class="btn btn-sm btn-laranja" type="submit">Enviar convite</button></form>`
        : `<p class="small muted">Publique um animal para poder convidar.</p>`}
    </article>`).join("") : `<p class="muted">Nenhum lar com perfil aberto neste filtro ainda. Divulgue o "perfil de lar" para quem quer adotar.</p>`;
  $$("[data-invite]", mainEl).forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    await withLoading($('button[type="submit"]', f), async () => {
      try { const key = await rpc("central_invite", { p_home: f.dataset.invite, p_animal: f.animal.value, p_body: f.body.value }); toast("Convite enviado!", "ok"); space = "tudo"; renderSpaces(); await loadList(); openThread(key); }
      catch (er) { toast(er.message, "bad"); }
    });
  }));
}

// ---- necessidades da ONG
async function toolNeeds() {
  toolFrame("Pedir ajuda", "Necessidades da sua ONG que empresas parceiras podem assumir", `
    <form class="form ltool-form" data-need-new novalidate>
      <div class="form-row"><div class="field"><label for="nd-t">O que falta?</label><input class="input" id="nd-t" name="title" maxlength="100" required placeholder="Ex.: 30 kg de ração para filhotes"></div>
        <div class="field"><label for="nd-c">Categoria</label><select class="select" id="nd-c" name="category">${Object.entries(NEED_CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div></div>
      <div class="form-row"><div class="field"><label for="nd-q">Quantidade</label><input class="input" id="nd-q" name="quantity" type="number" min="1" step="any"></div>
        <div class="field"><label for="nd-u">Unidade</label><input class="input" id="nd-u" name="unit" maxlength="20" placeholder="kg, doses, unidades"></div></div>
      <div class="field"><label for="nd-d">Detalhes</label><textarea class="textarea" id="nd-d" name="description" maxlength="800" rows="3" placeholder="Para quantos animais, prazo, marca preferida"></textarea></div>
      <button class="btn btn-laranja" type="submit">Publicar necessidade</button>
      <p class="small muted">Ela aparece no mural das empresas parceiras e na página da sua ONG. Quando uma empresa assumir, vocês combinam a entrega aqui na central.</p>
    </form><h3 class="mt-3">Suas necessidades</h3><div data-needs><div class="loading-page"><span class="spinner"></span></div></div>`);
  const f = $("[data-need-new]", mainEl);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (f.title.value.trim().length < 3) { toast("Descreva o que falta.", "bad"); return; }
    await withLoading($('button[type="submit"]', f), async () => {
      try {
        await sb.from("org_needs").insert({ org_id: myOrg.id, title: f.title.value.trim(), category: f.category.value, quantity: f.quantity.value ? Number(f.quantity.value) : null, unit: f.unit.value.trim() || null, description: f.description.value.trim() || null }, { returning: false });
        toast("Necessidade publicada.", "ok"); toolNeeds();
      } catch (er) { toast(er.message, "bad"); }
    });
  });
  let data = [];
  try { ({ data } = await sb.from("org_needs").select("id,title,category,quantity,unit,status,created_at,pledged_org,organizations!org_needs_pledged_org_fkey(trade_name)").eq("org_id", myOrg.id).order("created_at", { ascending: false })); } catch { /* lista vazia */ }
  const S = { aberta: "Aberta", assumida: "Assumida", concluida: "Entregue", cancelada: "Cancelada" };
  $("[data-needs]", mainEl).innerHTML = data?.length ? `<ul class="lneeds">${data.map((n) => `<li><div><strong>${esc(n.title)}</strong><small>${esc(NEED_CAT[n.category])}${n.quantity ? ` · ${esc(n.quantity)} ${esc(n.unit || "")}` : ""}${n.organizations?.trade_name ? ` · por ${esc(n.organizations.trade_name)}` : ""}</small></div>
    <span class="pill pill-${n.status}">${S[n.status]}</span>${n.status === "aberta" ? `<button type="button" class="btn btn-sm btn-ghost" data-need-cancel="${esc(n.id)}">Cancelar</button>` : ""}</li>`).join("")}</ul>` : `<p class="muted">Nenhuma necessidade publicada ainda.</p>`;
  $$("[data-need-cancel]", mainEl).forEach((b) => b.addEventListener("click", async () => {
    try { await sb.from("org_needs").update({ status: "cancelada", updated_at: new Date().toISOString() }, { returning: false }).eq("id", b.dataset.needCancel); toolNeeds(); } catch (er) { toast(er.message, "bad"); }
  }));
}

// ---- mural de necessidades (empresas)
async function toolMural() {
  toolFrame("Mural de necessidades", "Adote uma necessidade: ajude uma ONG com o que ela realmente precisa", `<div class="lgrid" data-mural><div class="loading-page"><span class="spinner"></span></div></div>`);
  let data = [];
  try { ({ data } = await sb.from("org_needs").select("id,title,category,quantity,unit,description,created_at,organizations!org_needs_org_id_fkey(trade_name,city,state,slug)").eq("status", "aberta").order("created_at", { ascending: false }).limit(60)); } catch { /* mural vazio */ }
  $("[data-mural]", mainEl).innerHTML = data?.length ? data.map((n) => `<article class="lhome lneed-card">
      <header><span class="lneed-ico">${icons.gift}</span><div><strong>${esc(n.title)}</strong><small>${esc(n.organizations?.trade_name || "")} · ${esc([n.organizations?.city, n.organizations?.state].filter(Boolean).join("-"))}</small></div></header>
      <p class="lhome-tags">${esc(NEED_CAT[n.category])}${n.quantity ? ` · ${esc(n.quantity)} ${esc(n.unit || "")}` : ""} · ${esc(timeAgo(n.created_at))}</p>
      ${n.description ? `<p>${esc(n.description)}</p>` : ""}
      <form class="linvite" data-pledge="${esc(n.id)}"><textarea class="textarea" name="body" rows="2" maxlength="600">Olá! Nossa empresa quer assumir esta necessidade. Como combinamos a entrega?</textarea><button class="btn btn-sm btn-laranja" type="submit">Assumir esta necessidade</button></form>
    </article>`).join("") : `<p class="muted">Nenhuma necessidade aberta agora. Volte em breve: as ONGs publicam o que falta por aqui.</p>`;
  $$("[data-pledge]", mainEl).forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    await withLoading($('button[type="submit"]', f), async () => {
      try { const key = await rpc("central_need_pledge", { p_need: f.dataset.pledge, p_body: f.body.value }); toast("Necessidade assumida. Combine a entrega com a ONG.", "ok"); space = "tudo"; renderSpaces(); await loadList(); openThread(key); }
      catch (er) { toast(er.message, "bad"); }
    });
  }));
}

// ---- extrato (organizações)
async function toolExtrato(month) {
  const now = new Date();
  const m = month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  toolFrame("Extrato da causa", `${myOrg?.trade_name || "Sua organização"} · como um extrato do banco, mas do impacto`, `
    <form class="lfilters" data-ex><label class="sr-only" for="ex-m">Mês</label><input class="input" id="ex-m" type="month" name="m" value="${m}" max="${now.toISOString().slice(0, 7)}"><button class="btn btn-sm btn-azul" type="submit">Ver mês</button></form>
    <div data-ex-body><div class="loading-page"><span class="spinner"></span></div></div>`);
  $("[data-ex]", mainEl).addEventListener("submit", (e) => { e.preventDefault(); toolExtrato(e.currentTarget.m.value); });
  try {
    const [st, tl] = await Promise.all([rpc("org_statement", { p_org: myOrg.id, p_month: `${m}-01` }), rpc("org_timeline", { p_org: myOrg.id })]);
    const ong = side === "ong";
    const lines = ong
      ? [["Animais publicados", st.animais_publicados, "+"], ["Adoções concluídas", st.adocoes, "+"], ["Pedidos de adoção recebidos", st.pedidos, "+"], ["Acompanhamentos pós-adoção", st.acompanhamentos, "+"], ["Necessidades atendidas por empresas", st.necessidades_atendidas, "+"]]
      : [["Necessidades de ONGs atendidas", st.necessidades_atendidas, "+"], ["Conversas com ONGs", tl.filter((t) => t.kind === "conversa" && t.at.slice(0, 7) === m).length, "+"]];
    const mesNome = new Date(`${m}-15`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    $("[data-ex-body]", mainEl).innerHTML = `
      <div class="lstatement">
        <div class="lst-hero"><small>Saldo de vidas em ${esc(mesNome)}</small><strong>${ong ? st.adocoes : st.necessidades_atendidas}</strong><span>${ong ? "adoções concluídas" : "necessidades atendidas"}</span>
          ${ong && st.dias_ate_adocao != null ? `<em>Tempo médio até a adoção: ${esc(st.dias_ate_adocao)} dias</em>` : ""}</div>
        <ul class="lst-lines">${lines.map(([l, v, s]) => `<li><span>${esc(l)}</span><b class="${v ? "pos" : ""}">${v ? s : ""}${v}</b></li>`).join("")}
          ${ong ? `<li class="saldo"><span>Esperando um lar agora</span><b>${st.disponiveis}</b></li><li class="saldo"><span>Necessidades em aberto</span><b>${st.necessidades_abertas}</b></li>` : ""}</ul>
      </div>
      ${ong ? `<div class="lst-trust">${trustRing(st.confianca, myOrg.trade_name)}</div>` : ""}
      <h3 class="mt-3">Linha do tempo</h3>
      <ol class="ltimeline">${tl.slice(0, 40).map((t) => `<li class="tl-${esc(t.kind)}"><time>${esc(fmtDateTime(t.at))}</time><span>${t.link ? `<a href="${esc(t.link)}">${esc(t.label)}</a>` : esc(t.label)}</span></li>`).join("") || "<li>Sem eventos ainda.</li>"}</ol>`;
  } catch (er) { $("[data-ex-body]", mainEl).innerHTML = `<p>${esc(er.message)}</p>`; }
}

// ---- comunicados
async function toolComunicados() {
  toolFrame("Comunicados", "Avisos da equipe do Meu Amigo pra Vida", `
    ${staff ? `<details class="lcompose"><summary>Publicar um comunicado</summary><form class="form ltool-form" data-ann novalidate>
      <div class="form-row"><div class="field"><label for="an-a">Para</label><select class="select" id="an-a" name="audience"><option value="ongs">ONGs e protetores</option><option value="empresas">Empresas</option><option value="pessoas">Pessoas (adotantes)</option><option value="todos">Todos</option></select></div>
        <div class="field"><label for="an-s">Estado (opcional)</label><select class="select" id="an-s" name="state">${ufOptions("").replace('<option value="">UF</option>', '<option value="">Todo o Brasil</option>')}</select></div></div>
      <div class="field"><label for="an-t">Título</label><input class="input" id="an-t" name="title" maxlength="120" required></div>
      <div class="field"><label for="an-b">Mensagem</label><textarea class="textarea" id="an-b" name="body" rows="4" maxlength="4000" required></textarea></div>
      <div class="field"><label for="an-l">Link (opcional)</label><input class="input" id="an-l" name="link" placeholder="/eventos ou https://..."></div>
      <label class="check"><input type="checkbox" name="email"> Enviar também por e-mail</label>
      <button class="btn btn-laranja" type="submit">Publicar</button></form></details>` : ""}
    <div data-anns><div class="loading-page"><span class="spinner"></span></div></div>`);
  $("[data-ann]", mainEl)?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    if (f.title.value.trim().length < 3 || f.body.value.trim().length < 3) { toast("Preencha título e mensagem.", "bad"); return; }
    await withLoading($('button[type="submit"]', f), async () => {
      try { await rpc("central_announce", { p_audience: f.audience.value, p_state: f.state.value || null, p_title: f.title.value, p_body: f.body.value, p_link: f.link.value || null, p_email: f.email.checked }); toast("Comunicado publicado.", "ok"); toolComunicados(); }
      catch (er) { toast(er.message, "bad"); }
    });
  });
  const list = await rpc("central_announcements").catch(() => []);
  const A = { ongs: "ONGs", empresas: "Empresas", pessoas: "Adotantes", todos: "Todos" };
  $("[data-anns]", mainEl).innerHTML = list.length ? list.map((a) => `<article class="lann ${a.read ? "" : "new"}"><header><strong>${esc(a.title)}</strong><small>${esc(fmtDateTime(a.created_at))}${staff ? ` · para ${esc(A[a.audience])}${a.state ? ` em ${esc(a.state)}` : ""}` : ""}</small></header><p>${esc(a.body)}</p>${a.link ? `<a class="link" href="${esc(a.link)}">Saiba mais</a>` : ""}</article>`).join("") : `<p class="muted">Nenhum comunicado por enquanto.</p>`;
  rpc("central_announcements_read").catch(() => {});
}

// ---------------------------------------------------------------- nova conversa
function newMenu() {
  const opts = [["ticket", icons.chat, "Falar com a equipe", "Dúvidas, suporte, privacidade ou denúncia"]];
  if (side !== "pessoa" && myOrg) opts.push(["parceria", icons.store, side === "ong" ? "Propor parceria a uma empresa" : "Propor parceria a uma ONG", "Feiras, doações, campanhas juntos"]);
  if (side === "ong") opts.push(["lares", icons.home, "Convidar um lar", "Encontre quem quer adotar"], ["necessidade", icons.gift, "Pedir ajuda", "Publique o que sua ONG precisa"]);
  if (side === "empresa") opts.push(["mural", icons.gift, "Adotar uma necessidade", "Veja o que as ONGs precisam"]);
  if (side === "pessoa") opts.push(["lar", icons.home, "Criar meu perfil de lar", "Deixe o animal certo encontrar você"], ["adote", icons.paw, "Ver animais para adoção", "E enviar um pedido"]);
  toolFrame("Nova conversa", "O que você quer fazer?", `<div class="lnew">${opts.map(([k, ic, t, d]) => `<button type="button" class="lnew-opt" data-opt="${k}">${ic}<span><strong>${esc(t)}</strong><small>${esc(d)}</small></span></button>`).join("")}</div>`);
  $$("[data-opt]", mainEl).forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.opt;
    if (k === "ticket") newTicket();
    else if (k === "parceria") newPartnership();
    else if (k === "adote") location.href = "/adote";
    else if (k === "necessidade") setSpace("minhas-necessidades");
    else setSpace(k);
  }));
}

function newTicket(topic = "duvida", subject = "") {
  toolFrame("Falar com a equipe", "Respondemos pela própria central", `<form class="form ltool-form" data-ticket novalidate>
    <div class="field"><label for="tk-t">Assunto</label><select class="select" id="tk-t" name="topic">${Object.entries(TOPIC).map(([k, v]) => `<option value="${k}" ${k === topic ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="field"><label for="tk-s">Resumo</label><input class="input" id="tk-s" name="subject" maxlength="140" required value="${esc(subject)}"></div>
    <div class="field"><label for="tk-b">Mensagem</label><textarea class="textarea" id="tk-b" name="body" rows="5" maxlength="4000" required></textarea></div>
    <button class="btn btn-laranja" type="submit">Abrir atendimento</button>
    <p class="small muted">Denúncias têm prioridade e resposta em até 4 horas. Em flagrante de maus-tratos, ligue 190.</p></form>`);
  $("[data-ticket]", mainEl).addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    if (f.subject.value.trim().length < 3 || f.body.value.trim().length < 3) { toast("Conte um pouco mais.", "bad"); return; }
    await withLoading($('button[type="submit"]', f), async () => {
      try { const key = await rpc("central_open_ticket", { p_topic: f.topic.value, p_subject: f.subject.value, p_body: f.body.value }); space = "tudo"; renderSpaces(); await loadList(); openThread(key); }
      catch (er) { toast(er.message, "bad"); }
    });
  });
}

async function newPartnership() {
  toolFrame("Propor parceria", side === "ong" ? "Empresas parceiras verificadas" : "ONGs e protetores verificados", `<div data-dir><div class="loading-page"><span class="spinner"></span></div></div>`);
  const dir = await rpc("central_partner_directory", { p_state: null }).catch((er) => { toast(er.message, "bad"); return []; });
  $("[data-dir]", mainEl).innerHTML = dir.length ? `<form class="form ltool-form" data-partner novalidate>
      <div class="field"><label for="pt-o">Com quem</label><select class="select" id="pt-o" name="org">${dir.map((o) => `<option value="${esc(o.id)}">${esc(o.name)} · ${esc([o.city, o.state].filter(Boolean).join("-"))}</option>`).join("")}</select></div>
      <div class="field"><label for="pt-s">Assunto</label><input class="input" id="pt-s" name="subject" maxlength="140" value="${side === "ong" ? "Parceria para feira de adoção" : "Queremos apoiar sua ONG"}"></div>
      <div class="field"><label for="pt-b">Mensagem</label><textarea class="textarea" id="pt-b" name="body" rows="4" maxlength="4000" required></textarea></div>
      <button class="btn btn-laranja" type="submit">Enviar proposta</button></form>` : `<p class="muted">Ainda não há organizações do outro lado aprovadas. Volte em breve.</p>`;
  $("[data-partner]", mainEl)?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    if (f.body.value.trim().length < 3) { toast("Escreva sua proposta.", "bad"); return; }
    await withLoading($('button[type="submit"]', f), async () => {
      try { const key = await rpc("central_open_partnership", { p_target_org: f.org.value, p_subject: f.subject.value, p_body: f.body.value }); space = "tudo"; renderSpaces(); await loadList(); openThread(key); }
      catch (er) { toast(er.message, "bad"); }
    });
  });
}

// ---------------------------------------------------------------- início
async function start() {
  ctx = await requireAuth({ onboarding: false });
  if (!ctx) { mainEl.innerHTML = `<div class="lacos-empty"><h1>Central indisponível</h1><p>O site ainda não está conectado ao banco de dados.</p></div>`; return; }
  me = ctx.profile.id;
  staff = isStaff(ctx);
  myOrg = ctx.org?.status === "aprovada" ? ctx.org : null;
  side = myOrg ? (["ong", "protetor_independente"].includes(myOrg.kind) ? "ong" : "empresa") : "pessoa";
  $("[data-new]").addEventListener("click", () => { openKey = null; newMenu(); });
  $("[data-search]").addEventListener("input", (e) => { query = e.target.value; renderList(); });
  const params = new URLSearchParams(location.search);
  space = spaces().some(([k]) => k === params.get("e")) ? params.get("e") : "tudo";
  await loadList();
  const c = params.get("c");
  if (c && /^[ac]:[0-9a-f-]{36}$/.test(c)) openThread(c);
  else if (!LIST_SPACES.has(space)) openTool(space);
  listTimer = setInterval(() => { if (!document.hidden) loadList(); }, 20000);
  window.addEventListener("resize", () => { if (!isMobile()) root.classList.remove("in-thread"); else if (openKey) root.classList.add("in-thread"); });
}
start();
