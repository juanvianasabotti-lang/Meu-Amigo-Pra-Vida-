// Páginas públicas de conteúdo: Doe, ONGs, Parceiros, Organização, Eventos, Blog, Artigo, Legais e Contato
import { observeReveal, photos } from "../app.js";
import sb from "../sb.js";
import {
  $, $$, esc, noindex, icons, L, ufOptions, slugFromPath, markdown, fmtDateLong, fmtDateTime, toast, withLoading,
  setFieldError, clearErrors, focusFirstError, isValidEmail, masks, qs, modal, bindMasks,
} from "../ui.js";
import {
  orgCard, bindCopy, pixBox, orgLogo, eventCard, postCard, petCard, bindFavorites, ANIMAL_CARD_COLS,
  emptyState, errorState, skeletons, ORG_PUBLIC_COLS, EVENT_PUBLIC_COLS, fotoFigure,
} from "../components.js";
import { FOTOS } from "../fotos.js";

const root = $("[data-page]");
const page = root?.dataset.page;
const ONG = "(ong,protetor_independente)";
const setMeta = (title, desc) => {
  document.title = `${title} · Meu Amigo pra Vida`;
  if (desc) document.querySelector('meta[name="description"]')?.setAttribute("content", desc.slice(0, 160));
};
const done = (el) => { observeReveal(el || document); photos(el || document); };

// ---------------------------------------------------------------------------
async function listOrgs(box, { ong, q = "", uf = "", pixOnly = false }) {
  box.innerHTML = skeletons(3, 260);
  const count = box.closest("section")?.querySelector("[data-count]");
  const filtered = Boolean(q || uf);
  try {
    let query = sb.from("organizations").select("slug,trade_name,kind,city,state,tagline,logo_url,services,pix_key,pix_key_type")
      .eq("status", "aprovada");
    query = ong ? query.in("kind", ["ong", "protetor_independente"]) : query.not("kind", "in", ONG);
    if (uf) query = query.eq("state", uf);
    if (q) query = query.ilike("trade_name", `*${q.replace(/[*%,()]/g, "")}*`);
    if (pixOnly) query = query.not("pix_key", "is", "null");
    const { data } = await query.order("trade_name").limit(120);
    const n = data?.length || 0;
    if (count) {
      const what = ong ? (n === 1 ? "organização verificada" : "organizações verificadas") : (n === 1 ? "empresa parceira" : "empresas parceiras");
      count.textContent = n ? `${n} ${what}${filtered ? " com esse filtro" : ""}` : "";
    }
    box.style.display = n ? "" : "block";
    if (n) box.innerHTML = data.map((o) => orgCard(o)).join("");
    else if (filtered) {
      box.innerHTML = emptyState({
        title: "Nada encontrado com esse filtro",
        text: "Tente outro estado ou outro nome. A lista cresce conforme novas organizações são verificadas.",
        cta: '<button class="btn btn-ghost" type="button" data-clear-filters>Limpar filtros</button>',
      });
      box.querySelector("[data-clear-filters]")?.addEventListener("click", () => {
        const sec = box.closest("section");
        sec.querySelectorAll("[data-filter-q]").forEach((i) => { i.value = ""; });
        sec.querySelectorAll("[data-filter-uf]").forEach((i) => { i.value = ""; });
        listOrgs(box, { ong, pixOnly });
      });
    } else if (pixOnly) {
      box.innerHTML = emptyState({
        photo: "cuidado-voluntario",
        title: "As chaves Pix das ONGs aparecem aqui",
        text: "Assim que as primeiras ONGs forem verificadas, as chaves Pix delas ficam listadas nesta parte. O valor vai direto para a ONG, sem passar pela plataforma.",
        cta: '<a class="btn btn-laranja" href="/ongs">Conhecer o trabalho das ONGs</a><a class="btn btn-ghost" href="/cadastro?tipo=ong">Cadastrar minha ONG</a>',
      });
    } else {
      box.innerHTML = emptyState(ong ? {
        photo: "abrigo-espera", pos: "50% 30%",
        title: "A lista de ONGs está começando",
        text: "As primeiras ONGs e protetores estão em verificação. Quando a equipe aprovar, eles aparecem aqui com página própria, contatos e chave Pix.",
        cta: '<a class="btn btn-laranja" href="/cadastro?tipo=ong">Cadastrar minha ONG</a><a class="btn btn-ghost" href="/contato?assunto=parceria">Indicar uma ONG</a>',
      } : {
        photo: "petshop-vira-lata", pos: "58% 50%",
        title: "Seja uma das primeiras empresas parceiras",
        text: "Pet shops, clínicas, banho e tosa, hotéis e adestradores aparecem aqui depois da verificação, com serviços, contatos e endereço.",
        cta: '<a class="btn btn-laranja" href="/cadastro?tipo=empresa">Quero ser parceiro</a><a class="btn btn-ghost" href="/contato?assunto=parceria">Indicar uma empresa</a>',
      });
    }
    bindCopy(box);
  } catch (e) { box.style.display = "block"; box.innerHTML = errorState(e); if (count) count.textContent = ""; }
  done(box);
}

// Profissionais parceiros cadastrados pela equipe (página Parceiros)
async function partnerHighlights() {
  const sec = $("[data-highlights-section]");
  const box = $("[data-highlights]");
  if (!sec || !box) return;
  let data;
  try {
    ({ data } = await sb.from("partner_highlights").select("id,name,headline,description,images,whatsapp,instagram,website,region")
      .eq("active", true).order("sort_order", { ascending: true }).order("created_at", { ascending: true }));
  } catch { return; }
  if (!data?.length) return;
  box.innerHTML = data.map((p) => {
    const tel = p.whatsapp ? p.whatsapp.replace(/^55/, "") : "";
    const msg = encodeURIComponent(`Olá, ${p.name}! Vi seus serviços no site Meu Amigo pra Vida e gostaria de um orçamento.`);
    return `<article class="destaque" data-reveal="up">
      <div class="destaque-imgs">${p.images.map((src, i) => `<button type="button" data-zoom="${esc(src)}" aria-label="Ampliar imagem ${i + 1} de ${esc(p.name)}"><img src="${esc(src)}" alt="${i === 0 ? `Divulgação de ${esc(p.name)}` : `Serviços e valores de ${esc(p.name)}`}" loading="lazy"></button>`).join("")}</div>
      <div>
        <h3>${esc(p.name)}</h3>
        ${p.headline ? `<p class="headline">${esc(p.headline)}</p>` : ""}
        ${p.region ? `<p class="regiao">${icons.pin} ${esc(p.region)}</p>` : ""}
        ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ""}
        <div class="flex gap-1 wrap">
          ${tel ? `<a class="btn btn-laranja" href="https://wa.me/55${esc(tel)}?text=${msg}" target="_blank" rel="noopener noreferrer">${icons.whatsapp} ${esc(masks.phone(tel))}</a>` : ""}
          ${p.instagram ? `<a class="btn btn-branco" href="https://instagram.com/${esc(p.instagram)}" target="_blank" rel="noopener noreferrer">${icons.instagram} @${esc(p.instagram)}</a>` : ""}
          ${p.website ? `<a class="btn btn-ghost" href="${esc(p.website)}" target="_blank" rel="noopener noreferrer">${icons.globe} Site</a>` : ""}
        </div>
      </div></article>`;
  }).join("");
  sec.classList.remove("hidden");
  $$("[data-zoom]", box).forEach((b) => b.addEventListener("click", () => {
    const body = document.createElement("div");
    body.className = "destaque-zoom";
    body.innerHTML = `<img src="${esc(b.dataset.zoom)}" alt="">`;
    modal({ title: b.closest(".destaque").querySelector("h3").textContent, body, wide: true });
  }));
  observeReveal?.(box);
}

function setupOrgList(ong) {
  const box = $(`[data-list="${ong ? "ongs" : "parceiros"}"]`);
  const ufSel = $("[data-filter-uf]");
  const qIn = $("[data-filter-q]");
  ufSel.innerHTML = ufOptions().replace('<option value="">UF</option>', '<option value="">Todo o Brasil</option>');
  let t;
  const run = () => listOrgs(box, { ong, q: qIn.value.trim(), uf: ufSel.value });
  ufSel.addEventListener("change", run);
  qIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 350); });
  run();
}

// ---------------------------------------------------------------------------
async function orgPage() {
  const box = $("[data-org]");
  const slug = slugFromPath("organizacao");
  try {
    const { data: o } = await sb.from("organizations").select(ORG_PUBLIC_COLS).eq("slug", slug).eq("status", "aprovada").maybeSingle();
    if (!o) { noindex(); box.innerHTML = emptyState({ title: "Organização não encontrada", text: "Ela pode não estar mais ativa.", cta: `<a class="btn" href="/ongs">Ver ONGs</a>` }); return; }
    const isOng = ["ong", "protetor_independente"].includes(o.kind);
    setMeta(o.trade_name, o.tagline || o.description || "");
    const [{ data: animals }, { data: events }, trust, { data: needs }] = await Promise.all([
      isOng ? sb.from("animals").select(ANIMAL_CARD_COLS).eq("organization_id", o.id).in("status", ["disponivel", "em_processo"]).order("approved_at", { ascending: false }).limit(24) : Promise.resolve({ data: [] }),
      sb.from("events").select("slug,title,summary,kind,starts_at,is_online,location_name,city,state").eq("organization_id", o.id).eq("status", "publicado").gte("starts_at", new Date(Date.now() - 86400000).toISOString()).order("starts_at").limit(6),
      isOng ? sb.rpc("org_trust", { p_org: o.id }).catch(() => null) : Promise.resolve(null),
      isOng ? (async () => { try { return await sb.from("org_needs").select("id,title,category,quantity,unit,status").eq("org_id", o.id).in("status", ["aberta", "assumida"]).order("created_at", { ascending: false }).limit(6); } catch { return { data: [] }; } })() : Promise.resolve({ data: [] }),
    ]);
    box.innerHTML = `
    <div class="poster poster-solo ${isOng ? "azul" : "rosa"}">
      <div class="poster-bg" aria-hidden="true"><span class="poster-word">${isOng ? "resgate" : "parceira"}</span></div>
      <div class="poster-copy">
      <div class="flex items-center gap-2 wrap" data-reveal="up">
        <div class="org-logo" style="width:110px;height:110px;border-radius:30px;font-size:2.4rem;background:var(--amarelo)">${orgLogo(o)}</div>
        <div><span class="eyebrow" style="margin-bottom:.5rem">${esc(L.orgKind[o.kind])} · verificada</span>
          <h1 class="mb-0">${esc(o.trade_name)}</h1>${o.city ? `<p class="lead mb-0">${esc(o.city)} - ${esc(o.state)}${o.founded_year ? ` · desde ${esc(o.founded_year)}` : ""}</p>` : ""}</div>
      </div>
      ${o.tagline ? `<p class="lead mt-2" data-reveal="up">${esc(o.tagline)}</p>` : ""}
      </div>
    </div>
    <div class="grid grid-2 section" style="align-items:start;padding-block:40px">
      <div class="card card-pad" data-reveal="up"><h2 class="h3">Sobre</h2><div class="prose">${o.description ? markdown(o.description) : "<p class='muted'>Em breve mais informações.</p>"}</div>
        ${o.services?.length ? `<div class="chips mt-2">${o.services.map((s) => `<span class="chip chip-amarelo">${esc(s)}</span>`).join("")}</div>` : ""}</div>
      <div class="card card-pad" data-reveal="up" style="--delay:.1s"><h2 class="h3">Contato</h2>
        <div class="flex gap-1 wrap">
          ${o.whatsapp ? `<a class="btn btn-sm btn-ghost" href="https://wa.me/55${esc(o.whatsapp.replace(/^55/, ""))}" target="_blank" rel="noopener noreferrer">${icons.whatsapp} WhatsApp</a>` : ""}
          ${o.instagram ? `<a class="btn btn-sm btn-ghost" href="https://instagram.com/${esc(o.instagram)}" target="_blank" rel="noopener noreferrer">${icons.instagram} @${esc(o.instagram)}</a>` : ""}
          ${o.website ? `<a class="btn btn-sm btn-ghost" href="${esc(o.website)}" target="_blank" rel="noopener noreferrer">${icons.globe} Site</a>` : ""}
          ${o.email ? `<a class="btn btn-sm btn-ghost" href="mailto:${esc(o.email)}"> E-mail</a>` : ""}
        </div>
        ${o.public_address ? `<p class="mt-2 mb-0" style="display:flex;gap:6px">${icons.pin} ${esc(o.public_address)}</p>` : ""}
        ${o.accepts_volunteers ? `<div class="notice ok mt-2">${icons.heart}<p>Aceita voluntários e lares temporários!</p></div>` : ""}
        ${isOng && o.pix_key ? `<h3 class="mt-3" style="font-size:1.1rem">Doe via Pix</h3>${pixBox(o)}<p class="small muted mt-1">O valor vai direto para a organização.</p>` : ""}
      </div>
    </div>
    ${isOng ? orgTrustBlock(o, trust, needs || []) : ""}
    ${isOng ? `<h2 class="h2 mb-3">Esperando um lar em <span class="hl hl-amarelo">${esc(o.trade_name)}</span></h2>
      ${animals?.length ? `<div class="pets-grid" data-pets>${animals.map((a) => petCard(a)).join("")}</div>` : `<p class="muted">Nenhum animal disponível agora. Volte em breve!</p>`}` : ""}
    ${events?.length ? `<h2 class="h2 mt-4 mb-3">Próximos eventos</h2><div class="grid grid-3">${events.map(eventCard).join("")}</div>` : ""}`;
    bindCopy(box);
    if (animals?.length) bindFavorites($("[data-pets]", box), animals.map((a) => a.id));
  } catch (e) { box.innerHTML = errorState(e); }
  done(box);
}

// Índice de confiança + pedidos de ajuda abertos (vindos da central Laços)
const NEED_LABEL = { racao: "Ração", castracao: "Castração", vacina: "Vacinas", medicamento: "Medicamentos", areia: "Areia", cobertor: "Cobertores", transporte: "Transporte", material: "Material", outro: "Outro" };
function orgTrustBlock(o, t, needs) {
  if (!t && !needs.length) return "";
  const forming = !t || t.level === "em_formacao";
  const score = forming ? null : t.score;
  const ring = score == null ? "" : `<div class="lring" style="--deg:${Math.round(score * 3.6)}deg"><span>${score}</span></div>`;
  const facts = t ? [
    t.response_hours != null ? `Responde pedidos em <strong>${t.response_hours < 24 ? "menos de 1 dia" : `${Math.round(t.response_hours / 24)} dias`}</strong> em média` : "",
    t.adoptions ? `<strong>${t.adoptions}</strong> ${t.adoptions === 1 ? "adoção concluída" : "adoções concluídas"} no último ano` : "",
    t.followups_due ? `Acompanhou <strong>${t.followups_done} de ${t.followups_due}</strong> adoções depois da entrega` : "",
    t.needs_done ? `<strong>${t.needs_done}</strong> ${t.needs_done === 1 ? "pedido de ajuda atendido" : "pedidos de ajuda atendidos"} por empresas` : "",
  ].filter(Boolean) : [];
  return `<div class="grid grid-2 mb-4" style="align-items:start">
    <div class="card card-pad" data-reveal="up"><h2 class="h3">Índice de confiança</h2>
      <div class="flex items-center gap-2">${ring}<p class="mb-0">${forming ? "Organização nova por aqui: o índice aparece depois das primeiras adoções feitas pelo site." : "Calculado pelo próprio site com o que a organização faz aqui: rapidez nas respostas, adoções concluídas, acompanhamento depois da entrega e perfil completo."}</p></div>
      ${facts.length ? `<ul class="mt-2 mb-0">${facts.map((f) => `<li>${f}</li>`).join("")}</ul>` : ""}
    </div>
    <div class="card card-pad" data-reveal="up" style="--delay:.1s"><h2 class="h3">Do que ${esc(o.trade_name)} precisa agora</h2>
      ${needs.length ? `<ul class="org-needs">${needs.map((n) => `<li><span class="chip chip-amarelo">${esc(NEED_LABEL[n.category] || "Outro")}</span> <span>${esc(n.title)}${n.quantity ? ` · ${esc(n.quantity)} ${esc(n.unit || "")}` : ""}</span>${n.status === "assumida" ? `<span class="chip chip-soft">Uma empresa assumiu</span>` : ""}</li>`).join("")}</ul>
        <p class="small muted mb-1">Tem um petshop, clínica ou empresa? Assuma um pedido pela central e a entrega fica registrada no extrato das duas.</p>
        <a class="btn btn-sm btn-laranja" href="/central?e=mural">Quero ajudar como empresa</a>` : `<p class="muted mb-0">Nenhum pedido de ajuda em aberto agora.</p>`}
    </div></div>`;
}

// ---------------------------------------------------------------------------
async function eventsPage() {
  const up = $('[data-list="eventos"]');
  const past = $('[data-list="eventos-passados"]');
  up.innerHTML = skeletons(3, 180);
  const cols = "slug,title,summary,kind,starts_at,is_online,location_name,city,state,organizer_name,organizations(trade_name)";
  const now = new Date(Date.now() - 86400000).toISOString();
  try {
    const [{ data: a }, { data: b }] = await Promise.all([
      sb.from("events").select(cols).eq("status", "publicado").gte("starts_at", now).order("starts_at").limit(60),
      sb.from("events").select(cols).in("status", ["publicado", "encerrado"]).lt("starts_at", now).order("starts_at", { ascending: false }).limit(12),
    ]);
    up.style.display = a?.length ? "" : "block";
    up.innerHTML = a?.length ? a.map(eventCard).join("") : emptyState({
      photo: "evento-ao-ar-livre", pos: "60% 50%",
      title: "Nenhum evento agendado agora",
      text: "ONGs e empresas parceiras divulgam aqui feiras de adoção, mutirões de castração, vacinação e arrecadações. Cada evento passa por moderação antes de aparecer.",
      cta: '<a class="btn btn-laranja" href="/cadastro?tipo=ong">Cadastrar minha ONG</a><a class="btn btn-ghost" href="/cadastro?tipo=empresa">Sou empresa</a>',
    });
    past.innerHTML = b?.length ? b.map(eventCard).join("") : `<p class="muted">Nenhum evento anterior.</p>`;
  } catch (e) { up.style.display = "block"; up.innerHTML = errorState(e); }
  done();
}

async function eventPage() {
  const box = $("[data-event]");
  const slug = slugFromPath("eventos");
  try {
    const { data: e } = await sb.from("events").select(`${EVENT_PUBLIC_COLS},organizations(slug,trade_name,logo_url,kind)`).eq("slug", slug).maybeSingle();
    if (!e || !["publicado", "encerrado"].includes(e.status)) { noindex(); box.innerHTML = emptyState({ title: "Evento não encontrado", text: "Confira a agenda completa.", cta: `<a class="btn" href="/eventos">Ver eventos</a>` }); return; }
    setMeta(e.title, e.summary);
    const where = e.is_online ? "Online" : [e.location_name, e.address, e.city && `${e.city} - ${e.state}`].filter(Boolean).join(" · ");
    box.innerHTML = `<a class="link small" href="/eventos">← Agenda</a>
      ${e.cover_url ? `<img src="${esc(e.cover_url)}" alt="" class="mt-2" style="width:100%;border-radius:var(--radius-lg);aspect-ratio:16/9;object-fit:cover" data-reveal="up">` : ""}
      <span class="chip chip-amarelo mt-3" style="display:inline-flex">${esc(L.eventKind[e.kind])}</span>
      <h1 class="h1 mt-1">${esc(e.title)}</h1><p class="lead">${esc(e.summary)}</p>
      <div class="card card-pad mb-3"><p class="mb-1" style="display:flex;gap:8px">${icons.calendar} <strong>${esc(fmtDateTime(e.starts_at))}${e.ends_at ? ` até ${esc(fmtDateTime(e.ends_at))}` : ""}</strong></p>
        <p class="mb-0" style="display:flex;gap:8px">${icons.pin} ${esc(where)}</p>
        ${e.organizations ? `<p class="mt-2 mb-0">Organizado por <a class="link" href="/organizacao/${esc(e.organizations.slug)}">${esc(e.organizations.trade_name)}</a></p>` : e.organizer_name ? `<p class="mt-2 mb-0">Organizado por <strong>${esc(e.organizer_name)}</strong></p>` : ""}
        ${e.external_url ? `<a class="btn btn-laranja mt-2" href="${esc(e.external_url)}" target="_blank" rel="noopener noreferrer">Inscrever-se / saber mais ↗</a>` : ""}</div>
      ${e.description ? `<div class="prose">${markdown(e.description)}</div>` : ""}`;
  } catch (er) { box.innerHTML = errorState(er); }
  done(box);
}

// ---------------------------------------------------------------------------
async function blogPage() {
  const box = $('[data-list="blog"]');
  const tabs = $("[data-cats]");
  box.innerHTML = skeletons(6, 380);
  try {
    const [{ data: cats }, { data: posts }] = await Promise.all([
      sb.from("blog_categories").select("id,name,slug,color").order("position"),
      sb.from("blog_posts").select("slug,title,excerpt,cover_url,cover_alt,published_at,reading_minutes,category_id,blog_categories(name,color)")
        .eq("status", "publicado").order("published_at", { ascending: false }).limit(60),
    ]);
    let cur = qs("categoria") || "";
    tabs.innerHTML = `<button class="tab" type="button" data-c="">Todos</button>${(cats || []).map((c) => `<button class="tab" type="button" data-c="${esc(c.slug)}">${esc(c.name)}</button>`).join("")}`;
    const render = () => {
      $$("[data-c]", tabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.c === cur)));
      const cat = (cats || []).find((c) => c.slug === cur);
      const list = (posts || []).filter((p) => !cat || p.category_id === cat.id);
      box.style.display = list.length ? "" : "block";
      box.innerHTML = list.length ? list.map(postCard).join("") : emptyState({ title: "Em breve", text: "Novos artigos chegando nesta categoria.", art: icons.book });
      done(box);
    };
    $$("[data-c]", tabs).forEach((b) => b.addEventListener("click", () => { cur = b.dataset.c; history.replaceState(null, "", cur ? `?categoria=${cur}` : location.pathname); render(); }));
    render();
  } catch (e) { box.style.display = "block"; box.innerHTML = errorState(e); }
}

const ART_PETS = ["boiadeiro", "chihuahua", "gato-himalaio", "gato-laranja", "gato-preto-branco", "gato-rajado", "golden", "labrador"];
const artPet = (seed = "", n = 0) => ART_PETS[([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) + n) % ART_PETS.length];
const ART_PHOTOS = ["estrada-de-terra", "gata-nas-folhas", "caramelo-cidade-historica", "gato-na-rua", "calcada-na-sombra", "primeiro-encontro", "muro-verde", "gato-na-calcada"].filter((n) => FOTOS[n]);
const artPhoto = (seed = "", n = 0) => ART_PHOTOS[([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11) + n) % ART_PHOTOS.length];

// Barra de leitura no topo: mostra o quanto do texto já foi lido.
function readProgress() {
  const bar = $(".read-progress");
  const main = $(".art-main");
  if (!bar || !main) return;
  const on = () => {
    const r = main.getBoundingClientRect();
    const total = r.height - window.innerHeight * 0.5;
    const done = Math.min(1, Math.max(0, -r.top / Math.max(1, total)));
    bar.style.transform = `scaleX(${done})`;
  };
  window.addEventListener("scroll", on, { passive: true });
  on();
}

// Vídeos do texto: tocam sem som só quando aparecem na tela e param fora dela;
// com "menos movimento" ligado, não tocam sozinhos (os controles continuam).
function articleVideos(main) {
  const vids = $$("video", main);
  if (!vids.length || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting && e.intersectionRatio >= 0.5) e.target.play().catch(() => {});
    else e.target.pause();
  }), { threshold: [0, 0.5] });
  vids.forEach((v) => io.observe(v));
}

// Insere fotos reais entre as seções do texto (a cada 2 subtítulos), com descrição e crédito.
function interleaveImages(main, seed) {
  const h2s = [...main.querySelectorAll("h2")];
  h2s.forEach((h, i) => {
    if (i === 0 || i % 2 !== 0) return;
    const name = artPhoto(seed, Math.floor(i / 2) - 1);
    const wrap = document.createElement("div");
    wrap.className = "art-inline";
    wrap.innerHTML = fotoFigure(name, { cls: "ratio-wide", sizes: "(max-width: 900px) 100vw, 760px" });
    h.before(wrap);
  });
}

async function postPage() {
  const box = $("[data-post]");
  const slug = slugFromPath("blog");
  try {
    const { data: p } = await sb.from("blog_posts").select("*,blog_categories(name,slug,color)").eq("slug", slug).maybeSingle();
    if (!p) { noindex(); box.innerHTML = emptyState({ title: "Artigo não encontrado", text: "Veja os outros conteúdos.", cta: `<a class="btn" href="/blog">Ver artigos</a>` }); return; }
    setMeta(p.title, p.excerpt);
    const color = p.blog_categories?.color || "laranja";
    const seed = p.slug || "x";
    const hero = p.cover_url || `/assets/img/animais/${artPet(seed)}.webp`;
    box.innerHTML = `
      <div class="read-progress" aria-hidden="true"></div>
      <header class="art-hero cat-${esc(color)}" data-reveal="up">
        <div class="art-hero-copy">
          <a class="link small" href="/blog">← Conscientização</a>
          ${p.blog_categories ? `<p class="art-kicker"><a href="/blog?categoria=${esc(p.blog_categories.slug)}">${esc(p.blog_categories.name)}</a></p>` : ""}
          <h1>${esc(p.title)}</h1>
          <p class="art-deck">${esc(p.excerpt)}</p>
          <p class="art-byline"><span>${esc(fmtDateLong(p.published_at))}</span><span>${esc(p.reading_minutes)} min de leitura</span></p>
        </div>
        <figure class="art-hero-media"><img src="${esc(hero)}" alt="${esc(p.cover_alt || "")}"></figure>
      </header>
      <div class="art-layout">
        <article class="art-main prose article-body">${markdown(p.content_md, { allowExternal: true })}</article>
        <aside class="art-side">
          <div class="art-cta-card">
            <img src="/assets/img/animais/${artPet(seed, 3)}.webp" alt="">
            <h2>Um amigo está esperando por você</h2>
            <p>Veja quem está pronto para ir para casa e envie seu pedido de adoção em poucos minutos.</p>
            <a class="btn btn-laranja btn-block" href="/adote">Quero adotar <span class="arrow">→</span></a>
            <a class="link small" href="/doar">Ou doe um animal ou ajude uma ONG</a>
          </div>
        </aside>
      </div>
      ${p.tags?.length ? `<div class="chips art-tags">${p.tags.map((t) => `<span class="chip chip-soft">#${esc(t)}</span>`).join("")}</div>` : ""}
      <section class="art-final">
        <div class="art-final-copy"><p class="art-kicker">Próximo passo</p><h2>Transforme esta leitura em um lar</h2>
          <p>Cada adoção muda duas vidas: a do animal e a de quem o recebe.</p>
          <a class="btn btn-branco" href="/adote">Ver animais para adoção <span class="arrow">→</span></a></div>
        <img src="/assets/img/animais/${artPet(seed, 5)}.webp" alt="">
      </section>`;
    const main = $(".art-main", box);
    interleaveImages(main, seed);
    readProgress();
    articleVideos(main);
    const { data: more } = await sb.from("blog_posts").select("slug,title,excerpt,cover_url,cover_alt,published_at,reading_minutes,blog_categories(name,color)")
      .eq("status", "publicado").neq("id", p.id).order("published_at", { ascending: false }).limit(3);
    if (more?.length) { $("[data-more]").innerHTML = more.map(postCard).join(""); $("[data-more-wrap]").classList.remove("hidden"); }
  } catch (e) { box.innerHTML = errorState(e); }
  done();
}

// ---------------------------------------------------------------------------
async function legalPage() {
  const box = $("[data-legal]");
  const kind = root.dataset.kind;
  try {
    const { data } = await sb.from("legal_documents").select("title,version,content_md,published_at").eq("kind", kind)
      .not("published_at", "is", "null").order("published_at", { ascending: false }).limit(1);
    const d = data?.[0];
    if (!d) throw new Error("Documento indisponível no momento.");
    box.innerHTML = `<span class="eyebrow">Versão ${esc(d.version)}</span><h1 class="h1">${esc(d.title)}</h1><div class="prose mt-3">${markdown(d.content_md, { allowExternal: true })}</div>`;
  } catch (e) { box.innerHTML = errorState(e); }
  done(box);
}

function contactPage() {
  const form = $("[data-contact]");
  const topic = qs("assunto");
  if (topic && form.topic.querySelector(`option[value="${CSS.escape(topic)}"]`)) form.topic.value = topic;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors(form);
    if (form.website.value) return; // armadilha anti-robô
    let ok = true;
    if (form.name.value.trim().length < 2) { ok = false; setFieldError(form.name, "Informe seu nome."); }
    if (!isValidEmail(form.email.value)) { ok = false; setFieldError(form.email, "E-mail inválido."); }
    if (form.message.value.trim().length < 10) { ok = false; setFieldError(form.message, "Escreva pelo menos 10 caracteres."); }
    if (!form.consent.checked) { ok = false; setFieldError(form.consent, "É preciso autorizar para respondermos."); }
    if (!ok) { focusFirstError(form); return; }
    await withLoading($('button[type="submit"]', form), async () => {
      try {
        await sb.from("contact_messages").insert({ name: form.name.value.trim(), email: form.email.value.trim().toLowerCase(), topic: form.topic.value, message: form.message.value.trim(), consent: true }, { returning: false });
        form.innerHTML = `<div class="notice ok">${icons.check}<p>Mensagem enviada! Responderemos no seu e-mail em breve.</p></div>`;
      } catch (er) { toast(er.message, "bad"); }
    });
  });
}

// Planos: alternância ONG/empresa, vagas de fundador e lista de interesse
const PLAN_OPTIONS = {
  ong: [["ainda_nao_sei", "Ainda não sei"], ["cuidar", "Cuidar · R$ 29 por mês"], ["instituicao", "Instituição · R$ 79 por mês"]],
  empresa: [["ainda_nao_sei", "Ainda não sei"], ["destaque", "Parceiro Destaque · R$ 49 por mês"], ["impacto", "Parceiro Impacto · R$ 149 por mês"],
    ["padrinho", "Padrinho · R$ 29 por mês"], ["padrinho_plus", "Padrinho Plus · R$ 79 por mês"], ["cota_bairro", "Cota Bairro · R$ 249 por mês"]],
};
const brl = (n, cents = false) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// Anima um número de preço (parte inteira grande + centavos pequenos)
function tweenPrice(card, to) {
  const num = $(".pcard-num", card), cent = $("[data-cent]", card);
  const from = Number(card.dataset.atual || 0);
  card.dataset.atual = to;
  const draw = (v) => {
    const r = Math.round(v * 100) / 100;
    if (Number.isInteger(to)) { num.textContent = Math.round(r); cent.textContent = ""; return; }
    num.textContent = Math.floor(r);
    cent.textContent = `,${String(Math.round((r - Math.floor(r)) * 100)).padStart(2, "0")}`;
  };
  if (calmo || from === to) { draw(to); return; }
  const t0 = performance.now(), dur = 650;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    draw(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step); else draw(to);
  };
  requestAnimationFrame(step);
}
const parsePreco = (v) => Number(String(v).replace(",", "."));

function planosCalculadoras() {
  const val = (id) => Number($(id)?.value || 0);
  const out = (k, t) => { const el = $(`[data-out="${k}"]`); if (el) el.textContent = t; };
  const ong = () => {
    const animais = val("#calc-animais"); out("animais", animais);
    out("porAnimal", brl(29 / animais, true));
    const total = val("#calc-doacoes"), ticket = val("#calc-ticket"), n = Math.max(1, Math.round(total / ticket));
    out("total", brl(total)); out("ticket", brl(ticket));
    const vaq = total * 0.064 + 0.5 * n, nosso = 79 + 1.99 * n, saldo = vaq - nosso;
    out("vaquinha", brl(vaq)); out("nosso", brl(nosso));
    const wrap = $('[data-out-wrap="saldo"]');
    wrap.classList.toggle("negativo", saldo < 0);
    out("saldo", saldo >= 0 ? brl(saldo) : brl(-saldo));
    out("saldoTxt", saldo >= 0 ? `a mais por mês na conta da ONG (${n} doações)` : `a menos com doações tão pequenas: aqui o ganho está na doação mensal automática, nos recibos e na prestação de contas`);
  };
  const emp = () => {
    const c = val("#calc-clientes"), g = val("#calc-gasto"), ret = c * g;
    out("clientes", c); out("gasto", brl(g)); out("retorno", brl(ret));
    out("retornoTxt", `por mês · ${(ret / 49).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} vezes o valor do plano`);
  };
  ["#calc-animais", "#calc-doacoes", "#calc-ticket"].forEach((id) => $(id)?.addEventListener("input", ong));
  ["#calc-clientes", "#calc-gasto"].forEach((id) => $(id)?.addEventListener("input", emp));
  ong(); emp();
}

async function planosPage() {
  const box = $("[data-planos]");
  const calc = $(".conta-zona");
  let ciclo = "m";
  const precos = () => $$(".pcard", box).forEach((card) => {
    const alvo = parsePreco($(".pcard-num", card).dataset[ciclo]);
    if (card.closest(".plano-grupo").dataset.aud !== box.dataset.show) card.dataset.atual = alvo;
    tweenPrice(card, alvo);
    const nota = $(".pcard-nota", card); nota.textContent = nota.dataset[ciclo === "m" ? "notaM" : "notaA"];
    const prot = $("[data-prot]", card); if (prot) prot.textContent = ciclo === "m" ? "R$ 19/mês" : "R$ 15,83/mês no anual (R$ 190)";
  });
  const showAud = (aud) => {
    box.dataset.show = aud; if (calc) calc.dataset.show = aud;
    $$(`.plano-grupo[data-aud="${aud}"] .pcard`, box).forEach((c) => { c.dataset.atual = 0; tweenPrice(c, parsePreco($(".pcard-num", c).dataset[ciclo])); });
  };
  box.classList.add("js-aud"); showAud(qs("para") === "empresa" ? "empresa" : "ong");
  if (box.dataset.show === "empresa") $("#aud-empresa").checked = true;
  $$('input[name="aud"]', box).forEach((r) => r.addEventListener("change", () => showAud(r.value)));
  $$('input[name="ciclo"]', box).forEach((r) => r.addEventListener("change", () => { ciclo = r.value; precos(); }));
  // Os números sobem do zero quando a área de preços aparece na tela
  if ("IntersectionObserver" in window && !calmo) {
    $$(".pcard", box).forEach((c) => { c.dataset.atual = 0; $(".pcard-num", c).textContent = "0"; $("[data-cent]", c).textContent = ""; });
    const io = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) { showAud(box.dataset.show); io.disconnect(); } }, { threshold: 0.2 });
    io.observe(box);
  }
  planosCalculadoras();

  const form = $("[data-fundadores]");
  const fillPlans = (aud, pick) => {
    form.plan.innerHTML = PLAN_OPTIONS[aud].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("");
    if (pick && PLAN_OPTIONS[aud].some(([v]) => v === pick)) form.plan.value = pick;
    $("[data-org-label]", form).innerHTML = `${aud === "ong" ? "Nome da ONG ou do protetor" : "Nome da empresa"} <span class="req">*</span>`;
  };
  const startAud = qs("para") === "empresa" ? "empresa" : "ong";
  form.audience.value = startAud; fillPlans(startAud, qs("plano"));
  $$('input[name="audience"]', form).forEach((r) => r.addEventListener("change", () => fillPlans(r.value)));
  $$("[data-quero]").forEach((a) => a.addEventListener("click", () => { form.audience.value = a.dataset.aud; fillPlans(a.dataset.aud, a.dataset.quero); }));
  $("[data-uf]", form).innerHTML = ufOptions();
  bindMasks(form);

  const spotsText = (s) => `Restam ${s.ong} ${s.ong === 1 ? "vaga" : "vagas"} de fundador para ONGs e ${s.empresa} para empresas.`;
  try {
    const s = await sb.rpc("plan_founder_spots");
    if (s) { $("[data-spots]").textContent = spotsText(s); $("[data-spots-big]").textContent = spotsText(s); }
  } catch { /* sem contagem, a página segue */ }

  form.addEventListener("submit", async (e) => {
    e.preventDefault(); clearErrors(form);
    if (form.website.value) return;
    let ok = true;
    if (form.org_name.value.trim().length < 2) { ok = false; setFieldError(form.org_name, "Informe o nome."); }
    if (form.contact_name.value.trim().length < 2) { ok = false; setFieldError(form.contact_name, "Informe seu nome."); }
    if (!isValidEmail(form.email.value.trim())) { ok = false; setFieldError(form.email, "Informe um e-mail válido."); }
    if (!form.consent.checked) { ok = false; setFieldError(form.consent, "É preciso autorizar para avisarmos você."); }
    if (!ok) { focusFirstError(form); return; }
    await withLoading($('button[type="submit"]', form), async () => {
      try {
        const r = await sb.rpc("plan_interest_join", {
          p_audience: form.audience.value, p_plan: form.plan.value, p_org_name: form.org_name.value.trim(),
          p_contact_name: form.contact_name.value.trim(), p_email: form.email.value.trim().toLowerCase(),
          p_phone: form.phone.value.trim() || null, p_city: form.city.value.trim() || null, p_state: form.state.value || null,
          p_note: form.note.value.trim() || null,
        });
        const msg = r?.already
          ? `Este e-mail já está na lista${r.founder ? " como fundador" : ""}. Avisaremos antes de a cobrança abrir.`
          : r?.founder
            ? `Pronto! Você é o fundador número ${r.position}: primeiro mês grátis e preço congelado por 24 meses. Avisaremos por e-mail antes de a cobrança abrir.`
            : "Pronto! Você está na lista e será avisado por e-mail antes de a cobrança abrir. As vagas de fundador já acabaram, mas a lista continua valendo.";
        form.innerHTML = `<div class="notice ok">${icons.check}<p>${esc(msg)}</p></div>`;
      } catch (er) { toast(er.message, "bad"); }
    });
  });
  done();
}

// ---------------------------------------------------------------------------
switch (page) {
  case "planos": planosPage(); break;
  case "garantias": done(); break;
  case "doar": listOrgs($('[data-list="ongs-pix"]'), { ong: true, pixOnly: true }); break;
  case "ongs": setupOrgList(true); break;
  case "parceiros": setupOrgList(false); partnerHighlights(); break;
  case "organizacao": orgPage(); break;
  case "eventos": eventsPage(); break;
  case "evento": eventPage(); break;
  case "blog": blogPage(); break;
  case "artigo": postPage(); break;
  case "legal": legalPage(); break;
  case "contato": contactPage(); break;
  default: break;
}
void masks;
