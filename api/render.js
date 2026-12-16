// =============================================================================
// Páginas de animal, organização e evento renderizadas no servidor (Vercel).
//
// Google, Bing e os robôs das IAs (ChatGPT, Perplexity, Claude...) leem estas
// páginas já com título, descrição, foto, link canônico, dados estruturados e o
// texto principal. No navegador, o JavaScript de sempre redesenha a página por
// cima. Endereço inexistente responde 404 de verdade.
// =============================================================================
const fs = require("fs");
const path = require("path");

const SITE = "https://www.meuamigopravida.com.br";
const SB = "https://phfeodwytcvrnesythiv.supabase.co";
const KEY = "sb_publishable_yuxQ8ANpbcU5GSadZBKU-A_WfKPCnTh"; // chave pública (a mesma do site)

const CFG = {
  animal: {
    tpl: "animal", table: "animals", base: "/adote/", container: "data-animal",
    sel: "name,slug,species,sex,size,age_group,breed,city,state,status,description,neutered,vaccinated,dewormed,good_with_children,good_with_dogs,good_with_cats,is_urgent,publisher_name,updated_at,animal_photos(storage_path,is_cover,position,alt_text)",
  },
  org: {
    tpl: "organizacao", table: "organizations", base: "/organizacao/", container: "data-org",
    sel: "kind,trade_name,slug,tagline,description,city,state,logo_url,cover_url,instagram,website,status,updated_at",
  },
  evento: {
    tpl: "evento", table: "events", base: "/eventos/", container: "data-event",
    sel: "kind,title,slug,summary,description,cover_url,starts_at,ends_at,is_online,location_name,address,city,state,status,organizer_name,updated_at",
  },
};

const SEXO = { macho: "macho", femea: "fêmea" };
const PORTE = { pequeno: "porte pequeno", medio: "porte médio", grande: "porte grande" };
const IDADE = { filhote: "filhote", adulto: "adulto", idoso: "idoso" };
const ORG_KIND = { ong: "ONG de proteção animal", protetor_independente: "Protetor(a) independente", petshop: "Pet shop", clinica_veterinaria: "Clínica veterinária", banho_e_tosa: "Banho e tosa", hotel_creche: "Hotel e creche para pets", adestramento: "Adestramento", outro: "Empresa parceira" };

const e = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ld = (o) => JSON.stringify(o).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
const plain = (md, n = 300) => {
  const t = String(md || "").replace(/[#*_>`\[\]()!-]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t;
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

async function template(name, host) {
  for (const dir of [path.join(process.cwd(), "public"), path.join(__dirname, "..", "public")]) {
    try { return fs.readFileSync(path.join(dir, name + ".html"), "utf8"); } catch { /* tenta o próximo */ }
  }
  const r = await fetch(`https://${host}/${name}`, { headers: { "x-render": "1" } });
  return r.text();
}

function photo(row) {
  const ph = (row.animal_photos || []).slice().sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || (a.position || 0) - (b.position || 0))[0];
  if (!ph || !ph.storage_path) return null;
  const s = ph.storage_path;
  if (/^https?:\/\//.test(s)) return s;
  if (s.startsWith("/")) return SITE + s;
  return `${SB}/storage/v1/object/public/animal-photos/${s.split("/").map(encodeURIComponent).join("/")}`;
}

function setHead(html, { title, desc, url, img, robots, jsonld, type = "website" }) {
  const full = `${title} · Meu Amigo pra Vida`;
  let out = html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${e(full)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${e(desc)}`)
    .replace(/(<meta name="robots" content=")[^"]*/, `$1${robots}`)
    .replace(/(<meta property="og:type" content=")[^"]*/, `$1${type}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${e(full)}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${e(desc)}`)
    .replace(/(<meta property="og:image" content=")[^"]*/, `$1${e(img)}`)
    .replace(/(<meta name="twitter:image" content=")[^"]*/, `$1${e(img)}`)
    .replace(/<link rel="canonical"[^>]*>\s*/g, "")
    .replace(/<meta property="og:url"[^>]*>\s*/g, "");
  const extra = `<link rel="canonical" href="${url}">\n  <meta property="og:url" content="${url}">\n  <meta name="twitter:title" content="${e(full)}">\n  <meta name="twitter:description" content="${e(desc)}">\n  ` +
    jsonld.map((j) => `<script type="application/ld+json">${ld(j)}</script>`).join("\n  ");
  return out.replace("</head>", `  ${extra}\n</head>`);
}

function crumbs(items) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) };
}

function fillContainer(html, attr, inner) {
  const re = new RegExp(`(<[a-z]+[^>]*\\b${attr}\\b[^>]*>)\\s*<div class="loading-page">[\\s\\S]*?<\\/div>`);
  return re.test(html) ? html.replace(re, `$1<div class="ssr">${inner}</div>`) : html;
}

function animalView(r, url) {
  const esp = r.species === "gato" ? (r.sex === "femea" ? "gata" : "gato") : (r.sex === "femea" ? "cachorra" : "cachorro");
  const facts = [IDADE[r.age_group], PORTE[r.size], r.breed].filter(Boolean).join(", ");
  const saude = [r.vaccinated && "vacinado", r.dewormed && "vermifugado", r.neutered && "castrado"].filter(Boolean);
  const conv = [r.good_with_children && "crianças", r.good_with_dogs && "cães", r.good_with_cats && "gatos"].filter(Boolean);
  const lugar = r.city ? `${r.city}-${r.state}` : "";
  const adotado = r.status === "adotado";
  const title = adotado ? `${r.name} já encontrou um lar` : `${r.name}, ${esp} para adoção${lugar ? ` em ${lugar}` : ""}`;
  const desc = adotado
    ? `${r.name} foi adotado pelo Meu Amigo pra Vida. Conheça outros cães e gatos esperando um lar.`
    : `${r.name} é ${r.sex === "femea" ? "uma" : "um"} ${esp}${lugar ? ` de ${lugar}` : ""} esperando um lar${facts ? `: ${facts}` : ""}. ${saude.length ? cap(saude.join(", ")) + ". " : ""}Adoção gratuita e responsável.`;
  const img = photo(r) || SITE + "/assets/img/og-image.jpg";
  const body = `<nav class="small" aria-label="Você está em"><a href="/">Início</a> › <a href="/adote">Adote</a> › <span>${e(r.name)}</span></nav>
    <h1>${e(title)}</h1>
    <img src="${e(img)}" alt="${e(`${r.name}, ${esp}${facts ? `, ${facts}` : ""}`)}" width="640" height="640" style="max-width:100%;height:auto;border-radius:20px">
    <ul>${facts ? `<li>Perfil: ${e(facts)}</li>` : ""}${lugar ? `<li>Cidade: ${e(lugar)}</li>` : ""}${saude.length ? `<li>Saúde: ${e(saude.join(", "))}</li>` : ""}${conv.length ? `<li>Convive bem com: ${e(conv.join(", "))}</li>` : ""}${r.publisher_name ? `<li>Responsável: ${e(r.publisher_name)}</li>` : ""}</ul>
    ${r.description ? `<p>${e(plain(r.description, 600))}</p>` : ""}
    <p>${adotado ? `<a href="/adote">Conheça outros cães e gatos para adoção</a>` : `<a href="/adotar/${e(r.slug)}">Quero adotar ${e(r.name)}</a> · <a href="/como-adotar">Como funciona a adoção</a>`}</p>`;
  const jsonld = [crumbs([["Início", SITE + "/"], ["Adote", SITE + "/adote"], [r.name, url]])];
  return { title, desc, img, body, jsonld, robots: adotado ? "noindex,follow" : "index,follow,max-image-preview:large", type: "article" };
}

function orgView(r, url) {
  const tipo = ORG_KIND[r.kind] || "Organização parceira";
  const lugar = r.city ? `${r.city}-${r.state}` : "";
  const ong = r.kind === "ong" || r.kind === "protetor_independente";
  const title = `${r.trade_name}${lugar ? ` · ${tipo} em ${lugar}` : ` · ${tipo}`}`;
  const desc = r.tagline || plain(r.description, 155) || `${r.trade_name}: ${tipo.toLowerCase()} verificada pelo Meu Amigo pra Vida.`;
  const img = r.cover_url || r.logo_url || SITE + "/assets/img/og-image.jpg";
  const ig = r.instagram ? `https://www.instagram.com/${String(r.instagram).replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//, "")}` : null;
  const body = `<nav class="small" aria-label="Você está em"><a href="/">Início</a> › <a href="${ong ? "/ongs" : "/parceiros"}">${ong ? "ONGs" : "Parceiros"}</a> › <span>${e(r.trade_name)}</span></nav>
    <h1>${e(r.trade_name)}</h1><p><strong>${e(tipo)}${lugar ? ` em ${e(lugar)}` : ""}</strong>, verificada pela equipe do Meu Amigo pra Vida.</p>
    ${r.tagline ? `<p>${e(r.tagline)}</p>` : ""}${r.description ? `<p>${e(plain(r.description, 800))}</p>` : ""}
    <p><a href="${ong ? "/adote" : "/parceiros"}">${ong ? "Ver animais para adoção" : "Ver outras empresas parceiras"}</a></p>`;
  const entity = { "@context": "https://schema.org", "@type": ong ? "NGO" : "LocalBusiness", name: r.trade_name, url, description: desc,
    image: img, address: { "@type": "PostalAddress", addressLocality: r.city || undefined, addressRegion: r.state || undefined, addressCountry: "BR" },
    sameAs: [ig, r.website].filter(Boolean) };
  if (r.logo_url) entity.logo = r.logo_url;
  return { title, desc, img, body, jsonld: [entity, crumbs([["Início", SITE + "/"], [ong ? "ONGs" : "Parceiros", SITE + (ong ? "/ongs" : "/parceiros")], [r.trade_name, url]])], robots: "index,follow", type: "profile" };
}

function eventView(r, url) {
  const quando = r.starts_at ? new Date(r.starts_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }) : "";
  const lugar = r.is_online ? "online" : [r.location_name, r.city && `${r.city}-${r.state}`].filter(Boolean).join(", ");
  const title = `${r.title}${quando ? ` · ${quando}` : ""}`;
  const desc = r.summary || plain(r.description, 155) || `${r.title}${lugar ? ` em ${lugar}` : ""}.`;
  const img = r.cover_url || SITE + "/assets/img/og-image.jpg";
  const encerrado = r.status === "encerrado" || (r.ends_at || r.starts_at) && new Date(r.ends_at || r.starts_at) < new Date();
  const body = `<nav class="small" aria-label="Você está em"><a href="/">Início</a> › <a href="/eventos">Eventos</a> › <span>${e(r.title)}</span></nav>
    <h1>${e(r.title)}</h1><p><strong>${e(quando)}${lugar ? ` · ${e(lugar)}` : ""}</strong></p>
    ${r.address && !r.is_online ? `<p>Endereço: ${e(r.address)}</p>` : ""}${r.summary ? `<p>${e(r.summary)}</p>` : ""}${r.description ? `<p>${e(plain(r.description, 800))}</p>` : ""}
    <p><a href="/eventos">Ver outras feiras e campanhas</a></p>`;
  const jsonld = [crumbs([["Início", SITE + "/"], ["Eventos", SITE + "/eventos"], [r.title, url]])];
  if (!r.is_online && r.starts_at && r.address) {
    jsonld.unshift({ "@context": "https://schema.org", "@type": "Event", name: r.title, startDate: r.starts_at, endDate: r.ends_at || undefined,
      eventStatus: "https://schema.org/EventScheduled", eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      image: [img], description: desc, isAccessibleForFree: true,
      location: { "@type": "Place", name: r.location_name || r.address, address: { "@type": "PostalAddress", streetAddress: r.address, addressLocality: r.city || undefined, addressRegion: r.state || undefined, addressCountry: "BR" } },
      organizer: { "@type": "Organization", name: r.organizer_name || "Meu Amigo pra Vida", url: SITE } });
  }
  return { title, desc, img, body, jsonld, robots: encerrado ? "noindex,follow" : "index,follow", type: "article" };
}

module.exports = async (req, res) => {
  const t = String(req.query.t || "");
  const slug = String(req.query.slug || "").toLowerCase();
  const c = CFG[t];
  const host = req.headers["x-forwarded-host"] || req.headers.host || "www.meuamigopravida.com.br";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  try {
    if (!c || !/^[a-z0-9-]{1,120}$/.test(slug)) {
      res.statusCode = 404;
      return res.end(await template("404", host));
    }
    const [tpl, rows] = await Promise.all([
      template(c.tpl, host),
      fetch(`${SB}/rest/v1/${c.table}?select=${encodeURIComponent(c.sel)}&slug=eq.${encodeURIComponent(slug)}&limit=1`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`supabase ${r.status}`)))),
    ]);
    const row = rows && rows[0];
    if (!row) {
      res.statusCode = 404;
      res.setHeader("Cache-Control", "public, s-maxage=300");
      return res.end(await template("404", host));
    }
    const url = SITE + c.base + row.slug;
    const v = t === "animal" ? animalView(row, url) : t === "org" ? orgView(row, url) : eventView(row, url);
    let html = setHead(tpl, { ...v, url });
    html = fillContainer(html, c.container, v.body);
    res.statusCode = 200;
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=86400");
    return res.end(html);
  } catch (err) {
    // Se o banco falhar, entrega o modelo de sempre (o JavaScript carrega o conteúdo no navegador)
    console.error(err);
    res.statusCode = 200;
    res.setHeader("Cache-Control", "no-store");
    try { return res.end(await template(c ? c.tpl : "404", host)); } catch { return res.end("Erro temporário. Tente novamente."); }
  }
};
