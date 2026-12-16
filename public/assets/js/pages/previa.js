// =============================================================================
// Prévia dos painéis por plano (só a equipe vê).
// Mostra como fica o painel de cada plano de ONG e de empresa, aba por aba,
// com dados de exemplo. Abas que o plano não inclui aparecem com cadeado e o
// conteúdo desfocado por trás, do jeito que a ONG ou a empresa vai ver.
// =============================================================================
import { requireAuth, isTeam } from "../app.js";
import { $, $$, icons, toast } from "../ui.js";

const PLANOS = {
  abrigo: { aud: "ong", nivel: 0, nome: "Abrigo", preco: "R$ 0", cor: "verde" },
  cuidar: { aud: "ong", nivel: 1, nome: "Cuidar", preco: "R$ 29/mês", cor: "azul" },
  instituicao: { aud: "ong", nivel: 2, nome: "Instituição", preco: "R$ 79/mês", cor: "laranja" },
  parceiro: { aud: "empresa", nivel: 0, nome: "Parceiro", preco: "R$ 0", cor: "verde" },
  destaque: { aud: "empresa", nivel: 1, nome: "Parceiro Destaque", preco: "R$ 49/mês", cor: "rosa" },
  impacto: { aud: "empresa", nivel: 2, nome: "Parceiro Impacto", preco: "R$ 149/mês", cor: "laranja" },
};
const NOME_NIVEL = { ong: ["Abrigo", "Cuidar", "Instituição"], empresa: ["Parceiro", "Parceiro Destaque", "Parceiro Impacto"] };
const CHAVE_NIVEL = { ong: ["abrigo", "cuidar", "instituicao"], empresa: ["parceiro", "destaque", "impacto"] };

const ABAS = {
  ong: [
    { id: "inicio", nome: "Início", nivel: 0, icon: "home" },
    { id: "animais", nome: "Animais", nivel: 0, icon: "paw" },
    { id: "pedidos", nome: "Pedidos", nivel: 0, icon: "heart" },
    { id: "central", nome: "Central Laços", nivel: 0, icon: "chat" },
    { id: "extrato", nome: "Extrato", nivel: 0, icon: "book" },
    { id: "saude", nome: "Saúde", nivel: 1, icon: "syringe" },
    { id: "triagem", nome: "Triagem", nivel: 1, icon: "search" },
    { id: "lares", nome: "Lares temporários", nivel: 1, icon: "home" },
    { id: "equipe", nome: "Equipe", nivel: 1, icon: "user" },
    { id: "doacoes", nome: "Doações", nivel: 2, icon: "gift" },
    { id: "plano", nome: "Plano", nivel: 0, icon: "shield" },
  ],
  empresa: [
    { id: "inicio", nome: "Início", nivel: 0, icon: "home" },
    { id: "perfil", nome: "Perfil e vitrine", nivel: 0, icon: "store" },
    { id: "central", nome: "Central Laços", nivel: 0, icon: "chat" },
    { id: "cupons", nome: "Cupons", nivel: 1, icon: "gift" },
    { id: "resultados", nome: "Resultados", nivel: 1, icon: "eye" },
    { id: "avaliacoes", nome: "Avaliações", nivel: 1, icon: "heart" },
    { id: "patrocinio", nome: "Patrocínio", nivel: 2, icon: "shield" },
    { id: "relatorio", nome: "Relatório de impacto", nivel: 2, icon: "download" },
    { id: "plano", nome: "Plano", nivel: 0, icon: "book" },
  ],
};
const LOCK = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
const ic = (n) => icons[n] || icons.paw;
const ORG = { ong: "Patinhas do Bairro", empresa: "PetShop Bom Trato" };

// ---------------------------------------------------------------- peças comuns
const tile = (rotulo, valor, sub, cor = "", bloqueado = false) => `<div class="pv-tile ${cor}${bloqueado ? " pv-tile-off" : ""}">
  <small>${rotulo}</small><strong>${bloqueado ? LOCK : valor}</strong><span>${bloqueado ? sub : sub}</span></div>`;
const chip = (t, tom = "") => `<span class="pv-chip ${tom}">${t}</span>`;
const foto = (n) => `/assets/img/animais/${n}.webp`;
const titulo = (h, sub = "") => `<div class="pv-title"><h2>${h}</h2>${sub ? `<p>${sub}</p>` : ""}</div>`;
const real = (href, t) => `<a class="btn btn-sm btn-branco" href="${href}">${t} ${icons.arrow}</a>`;

// ---------------------------------------------------------------- abas da ONG
const ONG_VIEWS = {
  inicio: (n) => `${titulo(`Olá, ${ORG.ong}!`, "O que precisa de você hoje")}
    <div class="pv-tiles">
      ${tile("Pedidos sem resposta", "3", "o mais antigo há 2 dias", "laranja")}
      ${tile("Acompanhamentos", "2", "adotantes vão mandar notícias", "verde")}
      ${tile("Mensagens novas", "5", "na Central Laços", "azul")}
      ${tile("Vacinas da semana", "4", n >= 1 ? "Luna, Thor e mais 2" : "no plano Cuidar", "rosa", n < 1)}
      ${tile("Doações de dezembro", "R$ 3.480", n >= 2 ? "42 doadores mensais" : "no plano Instituição", "amarelo", n < 2)}
    </div>
    <div class="pv-card"><h3>Hoje</h3><ul class="pv-todo">
      <li><input type="checkbox" checked disabled> Responder o pedido da Marina para a Pérola</li>
      <li><input type="checkbox" disabled> Confirmar a entrevista de sábado com o Rafael</li>
      <li><input type="checkbox" disabled> Postar as fotos novas do Thor</li>
      ${n >= 1 ? `<li><input type="checkbox" disabled> Vermífugo do Bento vence amanhã</li>` : ""}
    </ul></div>`,
  animais: () => `${titulo("Animais", "Publicados sem limite, em todos os planos")}
    <div class="pv-list">${[["golden", "Thor", "Cão adulto · grande", "Disponível", "verde"], ["gato-rajado", "Luna", "Gata filhote", "Em processo", "amarelo"], ["boiadeiro", "Pérola", "Cadela adulta · média", "Disponível", "verde"], ["gato-laranja", "Mel", "Gata adulta", "Adotada", "azul"]]
      .map(([f, nome, d, st, t]) => `<div class="pv-row"><img src="${foto(f)}" alt="" width="56" height="56"><div><strong>${nome}</strong><small>${d}</small></div>${chip(st, t)}</div>`).join("")}</div>
    <p class="mt-2">${real("/painel#animais", "Abrir os anúncios de verdade")}</p>`,
  pedidos: () => `${titulo("Pedidos de adoção", "Questionário completo, etapas e termo para imprimir")}
    <div class="pv-table"><table><thead><tr><th>Candidato</th><th>Animal</th><th>Etapa</th><th>Recebido</th></tr></thead><tbody>
      <tr><td>Marina S.</td><td>Pérola</td><td>${chip("Entrevista", "amarelo")}</td><td>15/12</td></tr>
      <tr><td>Rafael T.</td><td>Thor</td><td>${chip("Análise", "azul")}</td><td>14/12</td></tr>
      <tr><td>Camila R.</td><td>Luna</td><td>${chip("Visita", "rosa")}</td><td>12/12</td></tr>
      <tr><td>João P.</td><td>Mel</td><td>${chip("Em casa", "verde")}</td><td>02/12</td></tr>
    </tbody></table></div>`,
  central: () => `${titulo("Central Laços", "Grátis em todos os planos")}
    <div class="pv-card pv-card-cor"><p>Conversas com adotantes, empresas e equipe, perfis de lar, mural de necessidades e acompanhamento depois da adoção, tudo num lugar só.</p>
    ${real("/central", "Abrir a Central de verdade")}</div>`,
  extrato: () => `${titulo("Extrato de dezembro", "Como um extrato de banco, só que de vidas")}
    <div class="pv-extrato"><div class="pv-extrato-top"><small>Saldo de vidas</small><strong>3</strong><span>adoções concluídas · tempo médio de 18 dias</span></div>
      <ul>${[["Animais publicados", "+4"], ["Pedidos recebidos", "+11"], ["Acompanhamentos respondidos", "+5"], ["Necessidades atendidas por empresas", "+1"]].map(([a, b]) => `<li><span>${a}</span><strong>${b}</strong></li>`).join("")}</ul></div>`,
  saude: () => `${titulo("Saúde dos animais", "Vacinas, vermífugo e castração com lembrete automático")}
    <div class="pv-filtros">${chip("Todos", "preto")}${chip("Vence esta semana")}${chip("Atrasados")}${chip("Castração pendente")}</div>
    <div class="pv-table"><table><thead><tr><th>Animal</th><th>Vacina V10/V4</th><th>Antirrábica</th><th>Vermífugo</th><th>Castração</th></tr></thead><tbody>
      <tr><td><strong>Thor</strong></td><td>${chip("vence em 3 dias", "laranja")}</td><td>${chip("em dia", "verde")}</td><td>${chip("em dia", "verde")}</td><td>${chip("feita", "verde")}</td></tr>
      <tr><td><strong>Luna</strong></td><td>${chip("2ª dose dia 20", "amarelo")}</td><td>${chip("após 4 meses")}</td><td>${chip("atrasado", "vermelho")}</td><td>${chip("agendar", "amarelo")}</td></tr>
      <tr><td><strong>Pérola</strong></td><td>${chip("em dia", "verde")}</td><td>${chip("vence em 6 dias", "laranja")}</td><td>${chip("em dia", "verde")}</td><td>${chip("feita", "verde")}</td></tr>
      <tr><td><strong>Bento</strong></td><td>${chip("em dia", "verde")}</td><td>${chip("em dia", "verde")}</td><td>${chip("vence amanhã", "laranja")}</td><td>${chip("agendada dia 22", "amarelo")}</td></tr>
    </tbody></table></div>
    <p class="mt-2"><button class="btn btn-sm btn-azul" type="button" data-demo>${icons.plus} Registrar vacina</button></p>`,
  triagem: () => `${titulo("Triagem dos pedidos", "Pontuação pelo questionário, para ler primeiro quem tem mais chance de dar certo")}
    <div class="pv-filtros">${chip("Maior pontuação", "preto")}${chip("Com telas")}${chip("Já tem animais")}${chip("Casa toda de acordo")}</div>
    ${[["Marina S.", "Pérola", 92, ["Casa toda de acordo", "Já teve cães", "Trabalha em casa"], []], ["Camila R.", "Luna", 78, ["Telas nas janelas", "Casa toda de acordo"], ["Primeiro gato"]], ["Rafael T.", "Thor", 54, ["Quintal"], ["Fica 10 h fora", "Imóvel alugado sem regra clara"]]]
      .map(([nome, an, s, pos, neg]) => `<div class="pv-row pv-triagem"><div class="pv-score" style="--p:${s}"><span>${s}</span></div><div><strong>${nome}</strong> quer adotar <strong>${an}</strong><div class="pv-tags">${pos.map((t) => chip(`✓ ${t}`, "verde")).join("")}${neg.map((t) => chip(`! ${t}`, "amarelo")).join("")}</div></div>
        <div class="pv-respostas"><button class="btn btn-sm btn-branco" type="button" data-demo>Usar modelo de resposta</button></div></div>`).join("")}`,
  lares: () => `${titulo("Lares temporários", "Onde cada animal está, com quem e desde quando")}
    <div class="pv-kanban">${[["No abrigo", [["Thor", "golden", "desde 02/11"], ["Bento", "chihuahua", "desde 05/12"]]], ["Em lar temporário", [["Luna", "gato-rajado", "com a Bia, desde 28/11"]]], ["Indo para adoção", [["Pérola", "boiadeiro", "entrevista no sábado"]]]]
      .map(([col, itens]) => `<div class="pv-col"><h3>${col} <span>${itens.length}</span></h3>${itens.map(([n, f, d]) => `<div class="pv-kcard"><img src="${foto(f)}" alt="" width="40" height="40"><div><strong>${n}</strong><small>${d}</small></div></div>`).join("")}</div>`).join("")}</div>`,
  equipe: (n) => `${titulo("Equipe", n >= 2 ? "Voluntários ilimitados" : "Até 3 voluntários no plano Cuidar")}
    <div class="pv-list">${[["Ana Souza", "Responsável", "Tudo"], ["Bia Lima", "Voluntária", "Pedidos e Central"], ["Caio Reis", "Voluntário", "Saúde"]].map(([nome, papel, pode]) => `<div class="pv-row"><span class="pv-av">${nome.split(" ").map((p) => p[0]).join("")}</span><div><strong>${nome}</strong><small>${papel} · pode mexer em: ${pode}</small></div></div>`).join("")}</div>
    <div class="pv-card mt-2"><label class="label" for="pv-conv">Convidar por e-mail</label><div class="flex gap-1"><input class="input" id="pv-conv" placeholder="voluntario@email.com" readonly><button class="btn btn-sm btn-azul" type="button" data-demo>Convidar</button></div>
    <p class="small muted mb-0">${n >= 2 ? "Sem limite de pessoas." : "3 de 3 vagas usadas. No Instituição não há limite."}</p></div>`,
  doacoes: () => `${titulo("Doações", "Direto na conta da ONG, com 0% de taxa do Meu Amigo pra Vida")}
    <div class="pv-tiles">
      ${tile("Arrecadado em dezembro", "R$ 3.480", "+18% sobre novembro", "laranja")}
      ${tile("Doadores mensais", "42", "Pix Automático e cartão", "verde")}
      ${tile("Doação média", "R$ 42", "83 doações no mês", "azul")}
      ${tile("Taxa do site", "R$ 0", "só a tarifa do meio de pagamento", "amarelo")}
    </div>
    <div class="pv-card"><div class="pv-camp"><img src="${foto("chihuahua")}" alt="" width="64" height="64"><div><h3>Cirurgia do Bento</h3><div class="pv-bar"><span style="width:68%"></span></div><small><strong>R$ 1.360</strong> de R$ 2.000 · 31 apoiadores · faltam 9 dias</small></div></div></div>
    <div class="pv-table mt-2"><table><thead><tr><th>Quem</th><th>Valor</th><th>Forma</th><th>Recibo</th></tr></thead><tbody>
      <tr><td>Marina S.</td><td>R$ 50</td><td>Pix Automático (mensal)</td><td>enviado</td></tr>
      <tr><td>Doador anônimo</td><td>R$ 200</td><td>Pix · Cirurgia do Bento</td><td>enviado</td></tr>
      <tr><td>Lucas F.</td><td>R$ 30</td><td>Cartão (mensal)</td><td>enviado</td></tr>
    </tbody></table></div>
    <p class="mt-2"><button class="btn btn-sm btn-laranja" type="button" data-demo>Ver página de prestação de contas</button></p>`,
};

// ---------------------------------------------------------------- abas da empresa
const barras = () => {
  const dados = [["9/11", 142], ["16/11", 168], ["23/11", 151], ["30/11", 197], ["7/12", 231], ["14/12", 284]];
  const max = 300, w = 560, h = 180, bw = 44, gap = (w - 40 - dados.length * bw) / (dados.length - 1);
  return `<svg class="pv-chart" viewBox="0 0 ${w} ${h + 40}" role="img" aria-label="Visualizações do perfil por semana, de 142 a 284">
    ${[0, 100, 200, 300].map((v) => `<line x1="30" x2="${w}" y1="${h - (v / max) * h + 10}" y2="${h - (v / max) * h + 10}" class="pv-grid"/><text x="24" y="${h - (v / max) * h + 14}" text-anchor="end" class="pv-axis">${v}</text>`).join("")}
    ${dados.map(([sem, v], i) => { const x = 40 + i * (bw + gap), bh = (v / max) * h, y = h - bh + 10; const ult = i === dados.length - 1;
      return `<g><title>Semana de ${sem}: ${v} visualizações</title><path d="M${x} ${h + 10}V${y + 4}q0-4 4-4h${bw - 8}q4 0 4 4V${h + 10}z" class="${ult ? "pv-bar-on" : "pv-bar-off"}"/>
        <text x="${x + bw / 2}" y="${h + 30}" text-anchor="middle" class="pv-axis">${sem}</text>${ult || i === 0 ? `<text x="${x + bw / 2}" y="${y - 8}" text-anchor="middle" class="pv-val">${v}</text>` : ""}</g>`; }).join("")}
  </svg>`;
};
const EMP_VIEWS = {
  inicio: (n) => `${titulo(`Olá, ${ORG.empresa}!`, "Seu bairro e a causa, numa tela só")}
    <div class="pv-tiles">
      ${tile("Pedidos no mural", "4", "ONGs de Diadema precisando de ajuda", "laranja")}
      ${tile("Mensagens novas", "2", "na Central Laços", "azul")}
      ${tile("Visitas ao perfil", "284", n >= 1 ? "esta semana · +23%" : "no plano Destaque", "rosa", n < 1)}
      ${tile("Cupons usados", "7", n >= 1 ? "em dezembro" : "no plano Destaque", "verde", n < 1)}
      ${tile("ONG patrocinada", "Patinhas", n >= 2 ? "3 adoções este mês" : "no plano Impacto", "amarelo", n < 2)}
    </div>`,
  perfil: () => `${titulo("Perfil e vitrine", "Grátis, como garante o termo de parceria")}
    <div class="pv-card pv-vitrine"><span class="pv-av pv-av-g">BT</span><div><h3>PetShop Bom Trato ${chip("Verificada", "verde")}</h3><p class="mb-1">Banho e tosa, ração e acessórios · Diadema - SP</p><div class="pv-tags">${chip("Banho e tosa")}${chip("Ração")}${chip("Leva e traz")}</div></div></div>
    <p class="mt-2">${real("/painel#organizacao", "Editar o perfil de verdade")}</p>`,
  central: () => `${titulo("Central Laços", "Mural de necessidades das ONGs perto de você")}
    <div class="pv-list">${[["30 kg de ração para filhotes", "Patinhas do Bairro", "Ração"], ["Castração de 4 gatas", "Lar da Luna", "Castração"], ["Cobertores para o inverno", "Abrigo São Francisco", "Cobertor"]].map(([t, o, c]) => `<div class="pv-row"><span class="pv-chip amarelo">${c}</span><div><strong>${t}</strong><small>${o}</small></div><button class="btn btn-sm btn-laranja" type="button" data-demo>Assumir</button></div>`).join("")}</div>
    <p class="mt-2">${real("/central?e=mural", "Abrir o mural de verdade")}</p>`,
  cupons: () => `${titulo("Cupons", "Chegam a quem adotou na sua cidade, só se a pessoa aceitou receber")}
    <div class="pv-tiles">${tile("Enviados", "38", "em dezembro", "azul")}${tile("Abertos", "21", "55% dos enviados", "rosa")}${tile("Usados", "7", "1 em cada 3 abertos", "verde")}</div>
    <div class="pv-duas">
      <div class="pv-card"><h3>Seu cupom</h3>
        <label class="label">Título</label><input class="input" value="Kit primeiro mês" readonly>
        <label class="label mt-1">Oferta</label><input class="input" value="15% no primeiro banho e tosa" readonly>
        <label class="label mt-1">Validade</label><input class="input" value="30 dias depois do envio" readonly></div>
      <div class="pv-email"><small>Como aparece no e-mail de 7 dias do adotante</small>
        <div class="pv-email-card"><p class="pv-email-k">Uma ajuda para o primeiro mês</p><h4>Kit primeiro mês · PetShop Bom Trato</h4><p>15% no primeiro banho e tosa para a Pérola. Rua das Flores, 120, Diadema.</p><span class="pv-cupom">PEROLA15</span></div></div>
    </div>`,
  resultados: () => `${titulo("Resultados", "Visualizações do perfil por semana")}
    <div class="pv-tiles">${tile("Visualizações", "1.173", "últimas 6 semanas", "rosa")}${tile("Cliques no WhatsApp", "96", "8% das visitas", "verde")}${tile("Agendamentos", "23", "pelo botão do perfil", "azul")}</div>
    <div class="pv-card">${barras()}</div>`,
  avaliacoes: () => `${titulo("Avaliações", "Só quem adotou e usou o cupom pode avaliar")}
    <div class="pv-nota"><strong>4,8</strong><span class="pv-estrelas" aria-label="4,8 de 5">★★★★★</span><small>19 avaliações verificadas</small></div>
    ${[["Marina S.", "Levei a Pérola no primeiro banho e foram super cuidadosos com ela, que ainda estava assustada."], ["João P.", "Bom preço e explicaram tudo sobre a ração para gato adulto."]].map(([n, t]) => `<div class="pv-card"><strong>${n}</strong> ${chip("adotou pelo site", "verde")}<p class="mb-0 mt-1">${t}</p></div>`).join("")}`,
  patrocinio: () => `${titulo("Patrocínio", "Seu plano paga o Cuidar de uma ONG da sua cidade")}
    <div class="pv-card pv-patro"><span class="pv-av pv-av-g">PB</span><div><h3>Patinhas do Bairro</h3><p class="mb-1">Diadema - SP · patrocinada desde novembro</p><div class="pv-tags">${chip("3 adoções em dezembro", "verde")}${chip("40 animais com ficha de saúde", "azul")}${chip("índice de confiança 82", "amarelo")}</div></div></div>
    <div class="pv-selo"><span>Empresa Amiga</span><small>Patinhas do Bairro</small></div>
    <p class="small muted">O selo aparece no seu perfil e no da ONG. Você nunca vê dados de adotantes.</p>`,
  relatorio: () => `${titulo("Relatório de impacto", "4º trimestre de 2026 · pronto para ESG")}
    <div class="pv-tiles">${tile("Adoções na ONG apoiada", "9", "no trimestre", "verde")}${tile("Necessidades atendidas", "3", "ração, cobertores e transporte", "laranja")}${tile("Pessoas alcançadas", "1.940", "e-mails e página da ONG", "azul")}</div>
    <div class="pv-card"><h3>Resumo</h3><ul class="mb-0"><li>R$ 87 investidos no plano da ONG apoiada no trimestre.</li><li>Campanha "Inverno quentinho" assinada pelas duas marcas.</li><li>Relatório com logo, para site, redes e balanço.</li></ul></div>
    <p class="mt-2"><button class="btn btn-sm btn-laranja" type="button" data-demo>${icons.download} Baixar PDF</button></p>`,
};

const planoView = (key) => {
  const p = PLANOS[key];
  const pago = p.nivel > 0;
  return `${titulo("Seu plano", pago ? "Cancelamento a qualquer momento, sem multa" : "Grátis para sempre")}
    <div class="pv-plano pv-${p.cor}"><small>Plano atual</small><strong>${p.nome}</strong><span>${p.preco}</span></div>
    ${pago ? `<div class="pv-table mt-2"><table><thead><tr><th>Fatura</th><th>Valor</th><th>Situação</th><th>Nota</th></tr></thead><tbody>
      <tr><td>Dezembro</td><td>${p.preco.replace("/mês", "")}</td><td>${chip("paga por Pix Automático", "verde")}</td><td>NFS-e</td></tr>
      <tr><td>Novembro</td><td>${p.preco.replace("/mês", "")}</td><td>${chip("paga", "verde")}</td><td>NFS-e</td></tr></tbody></table></div>
      <p class="mt-2 flex gap-1 wrap"><button class="btn btn-sm btn-branco" type="button" data-demo>Trocar para o anual (2 meses grátis)</button><button class="btn btn-sm btn-ghost" type="button" data-demo>Cancelar sem multa</button></p>` : ""}
    ${p.nivel < 2 ? `<div class="pv-card pv-card-cor mt-2"><p class="mb-1"><strong>Próximo plano: ${NOME_NIVEL[p.aud][p.nivel + 1]}</strong></p><a class="btn btn-sm btn-laranja" href="/planos?para=${p.aud}">Ver os planos</a></div>` : ""}`;
};

// ---------------------------------------------------------------- tela
function render(box, key, aba) {
  const p = PLANOS[key], abas = ABAS[p.aud], atual = abas.find((a) => a.id === aba) || abas[0];
  const views = p.aud === "ong" ? ONG_VIEWS : EMP_VIEWS;
  const conteudo = atual.id === "plano" ? planoView(key) : views[atual.id](p.nivel);
  const travada = atual.nivel > p.nivel;
  const precisa = CHAVE_NIVEL[p.aud][atual.nivel];
  box.innerHTML = `
    <div class="pv-aviso">${icons.eye}<p><strong>Prévia interna.</strong> Só a equipe vê esta página. Os nomes e números são <strong>exemplos</strong>, para mostrar como o painel de cada plano vai ficar.</p></div>
    <div class="pv-picker" role="tablist" aria-label="Plano">
      ${["ong", "empresa"].map((aud) => `<div class="pv-picker-grupo"><span>${aud === "ong" ? "ONG" : "Empresa"}</span>${CHAVE_NIVEL[aud].map((k) => `<button type="button" role="tab" class="pv-plan pv-${PLANOS[k].cor}" aria-selected="${k === key}" data-plano="${k}"><strong>${PLANOS[k].nome}</strong><small>${PLANOS[k].preco}</small></button>`).join("")}</div>`).join("")}
    </div>
    <div class="dash pv-dash">
      <nav class="dash-nav" aria-label="Abas do painel">
        <div class="pv-org"><span class="pv-av">${p.aud === "ong" ? "PB" : "BT"}</span><div><strong>${ORG[p.aud]}</strong><small>${p.nome}</small></div></div>
        ${abas.map((a) => `<a href="?plano=${key}&aba=${a.id}" data-aba="${a.id}" ${a.id === atual.id ? 'aria-current="page"' : ""} class="${a.nivel > p.nivel ? "pv-off" : ""}">${ic(a.icon)} ${a.nome}${a.nivel > p.nivel ? `<span class="pv-lock" title="No plano ${NOME_NIVEL[p.aud][a.nivel]}">${LOCK}</span>` : ""}</a>`).join("")}
      </nav>
      <div class="dash-main">
        ${travada ? `<div class="pv-travada"><div class="pv-blur" aria-hidden="true" inert>${conteudo}</div>
          <div class="pv-cadeado"><span class="pv-cadeado-ic">${LOCK}</span><h2>${atual.nome} faz parte do plano ${NOME_NIVEL[p.aud][atual.nivel]}</h2>
            <p>É assim que ${p.aud === "ong" ? "a ONG" : "a empresa"} no plano ${p.nome} vê esta aba: o conteúdo aparece por trás, com um convite para conhecer o plano.</p>
            <div class="flex gap-1 wrap" style="justify-content:center"><button class="btn btn-laranja" type="button" data-plano="${precisa}" data-ir="${atual.id}">Ver no plano ${NOME_NIVEL[p.aud][atual.nivel]}</button><a class="btn btn-branco" href="/planos?para=${p.aud}">Página de planos</a></div></div></div>`
        : conteudo}
      </div>
    </div>`;
  $$("[data-demo]", box).forEach((b) => b.addEventListener("click", () => toast("Botão de exemplo: na prévia nada é salvo.", "info")));
  $$("[data-plano]", box).forEach((b) => b.addEventListener("click", () => ir(box, b.dataset.plano, b.dataset.ir || atual.id)));
  $$("[data-aba]", box).forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); ir(box, key, a.dataset.aba); }));
}
function ir(box, key, aba) {
  if (!ABAS[PLANOS[key].aud].some((a) => a.id === aba)) aba = "inicio";
  history.replaceState(null, "", `?plano=${key}&aba=${aba}`);
  render(box, key, aba);
}

(async () => {
  const box = $("[data-previa]");
  const ctx = await requireAuth({ onboarding: false });
  if (!ctx) return;
  if (!isTeam(ctx)) { box.innerHTML = `<div class="notice mt-3">${icons.shield}<p>Esta prévia é só para a equipe do Meu Amigo pra Vida. Veja os planos em <a class="link" href="/planos">/planos</a>.</p></div>`; return; }
  const q = new URLSearchParams(location.search);
  const key = PLANOS[q.get("plano")] ? q.get("plano") : "abrigo";
  ir(box, key, q.get("aba") || "inicio");
})();
