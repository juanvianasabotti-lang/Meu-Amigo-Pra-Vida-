// =============================================================================
// Sitemaps dinâmicos (Vercel). /sitemap.xml é um índice que aponta para:
//   /sitemap-paginas.xml  páginas fixas e artigos do blog (gerado no build)
//   /sitemap-animais.xml  animais disponíveis ou em processo de adoção
//   /sitemap-ongs.xml     ONGs, protetores e empresas aprovadas
//   /sitemap-eventos.xml  feiras e campanhas publicadas
// Atualiza sozinho, sem novo deploy, quando um animal ou ONG é aprovado.
// =============================================================================
const SITE = "https://www.meuamigopravida.com.br";
const SB = "https://phfeodwytcvrnesythiv.supabase.co";
const KEY = "sb_publishable_yuxQ8ANpbcU5GSadZBKU-A_WfKPCnTh";

const Q = {
  animais: { table: "animals", filter: "status=in.(disponivel,em_processo)", base: "/adote/", img: true },
  ongs: { table: "organizations", filter: "status=eq.aprovada", base: "/organizacao/" },
  eventos: { table: "events", filter: "status=eq.publicado", base: "/eventos/" },
};
const x = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

async function rows(q) {
  const sel = q.img ? "slug,name,updated_at,animal_photos(storage_path,is_cover)" : "slug,updated_at";
  const r = await fetch(`${SB}/rest/v1/${q.table}?select=${encodeURIComponent(sel)}&${q.filter}&order=updated_at.desc&limit=45000`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!r.ok) throw new Error(`supabase ${r.status}`);
  return r.json();
}

function photo(a) {
  const ph = (a.animal_photos || []).slice().sort((p, q) => Number(q.is_cover) - Number(p.is_cover))[0];
  if (!ph || !ph.storage_path) return null;
  const s = ph.storage_path;
  if (/^https?:\/\//.test(s)) return s;
  if (s.startsWith("/")) return SITE + s;
  return `${SB}/storage/v1/object/public/animal-photos/${s.split("/").map(encodeURIComponent).join("/")}`;
}

module.exports = async (req, res) => {
  const t = String(req.query.t || "index");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  try {
    if (t === "index") {
      const today = new Date().toISOString().slice(0, 10);
      const maps = ["paginas", ...Object.keys(Q)].map((n) => `  <sitemap><loc>${SITE}/sitemap-${n}.xml</loc>${n === "paginas" ? "" : `<lastmod>${today}</lastmod>`}</sitemap>`);
      return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps.join("\n")}\n</sitemapindex>\n`);
    }
    const q = Q[t];
    if (!q) { res.statusCode = 404; return res.end(""); }
    const list = await rows(q);
    const urls = list.filter((r) => r.slug).map((r) => {
      const img = q.img ? photo(r) : null;
      return `  <url><loc>${x(SITE + q.base + r.slug)}</loc>${r.updated_at ? `<lastmod>${r.updated_at.slice(0, 10)}</lastmod>` : ""}${img ? `<image:image><image:loc>${x(img)}</image:loc></image:image>` : ""}</url>`;
    });
    return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`);
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader("Retry-After", "600");
    return res.end("");
  }
};
