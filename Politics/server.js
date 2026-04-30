import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const CAMARA_BASE = "https://dadosabertos.camara.leg.br/api/v2";
const TRANSP_TOKEN = process.env.TRANSP_TOKEN;

const memoryCache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 10;

async function getCachedJson(url, options = {}) {
  const key = `${url}::${JSON.stringify(options)}`;
  const now = Date.now();

  const cached = memoryCache.get(key);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const response = await fetch(url, options);

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Erro ${response.status} ao acessar ${url}: ${text.slice(0, 300)}`,
    );
  }

  const data = await response.json();
  memoryCache.set(key, { timestamp: now, data });
  return data;
}

function normalizeDeputado(dep) {
  return {
    origem: "camara",
    id: dep.id,
    nome: dep.nome,
    partido: dep.siglaPartido,
    uf: dep.siglaUf,
    foto: dep.urlFoto,
    email: dep.email ?? null,
    cargo: "Deputado Federal",
  };
}

function formatCurrencyBRL(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(value || 0));
}

function aggregateExpenses(items) {
  const byType = new Map();
  let total = 0;

  for (const item of items) {
    const key = item.tipoDespesa || "Outros";
    const value = Number(item.valorLiquido || item.valorDocumento || 0);
    total += value;
    byType.set(key, (byType.get(key) || 0) + value);
  }

  const categorias = [...byType.entries()]
    .map(([categoria, valor]) => ({
      categoria,
      valor,
      valorFormatado: formatCurrencyBRL(valor),
      percentual: total > 0 ? Math.round((valor / total) * 100) : 0,
    }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 8);

  return {
    total,
    totalFormatado: formatCurrencyBRL(total),
    categorias,
  };
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, projeto: "politicareal" });
});

app.get("/api/camara/deputados", async (req, res) => {
  try {
    const {
      busca = "",
      siglaUf = "",
      siglaPartido = "",
      pagina = "1",
      itens = "12",
    } = req.query;

    const url = new URL(`${CAMARA_BASE}/deputados`);

    if (busca) url.searchParams.set("nome", busca);
    if (siglaUf) url.searchParams.set("siglaUf", siglaUf);
    if (siglaPartido) url.searchParams.set("siglaPartido", siglaPartido);

    url.searchParams.set("pagina", pagina);
    url.searchParams.set("itens", itens);
    url.searchParams.set("ordem", "ASC");
    url.searchParams.set("ordenarPor", "nome");

    const data = await getCachedJson(url.toString(), {
      headers: { Accept: "application/json" },
    });

    res.json({
      dados: (data.dados || []).map(normalizeDeputado),
      links: data.links || [],
    });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/camara/deputados/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const data = await getCachedJson(`${CAMARA_BASE}/deputados/${id}`, {
      headers: { Accept: "application/json" },
    });

    const d = data.dados;

    res.json({
      origem: "camara",
      id: d.id,
      nome: d.ultimoStatus?.nomeEleitoral || d.nomeCivil,
      nomeCivil: d.nomeCivil,
      partido: d.ultimoStatus?.siglaPartido,
      uf: d.ultimoStatus?.siglaUf,
      foto: d.ultimoStatus?.urlFoto,
      email: d.ultimoStatus?.email,
      situacao: d.ultimoStatus?.situacao,
      gabinete: d.ultimoStatus?.gabinete,
      sexo: d.sexo,
      escolaridade: d.escolaridade,
      dataNascimento: d.dataNascimento,
      municipioNascimento: d.municipioNascimento,
      ufNascimento: d.ufNascimento,
    });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/camara/deputados/:id/despesas-resumo", async (req, res) => {
  try {
    const { id } = req.params;
    const ano = String(req.query.ano || new Date().getFullYear());

    const url = new URL(`${CAMARA_BASE}/deputados/${id}/despesas`);
    url.searchParams.set("ano", ano);
    url.searchParams.set("itens", "100");
    url.searchParams.set("pagina", "1");
    url.searchParams.set("ordem", "DESC");
    url.searchParams.set("ordenarPor", "dataDocumento");

    const data = await getCachedJson(url.toString(), {
      headers: { Accept: "application/json" },
    });

    const resumo = aggregateExpenses(data.dados || []);

    res.json({
      ano,
      ...resumo,
      quantidadeRegistros: (data.dados || []).length,
    });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/camara/deputados/:id/proposicoes", async (req, res) => {
  try {
    const { id } = req.params;
    const { pagina = "1", itens = "10" } = req.query;

    const url = new URL(`${CAMARA_BASE}/proposicoes`);
    url.searchParams.set("idDeputadoAutor", id);
    url.searchParams.set("pagina", pagina);
    url.searchParams.set("itens", itens);
    url.searchParams.set("ordem", "DESC");
    url.searchParams.set("ordenarPor", "id");

    const data = await getCachedJson(url.toString(), {
      headers: { Accept: "application/json" },
    });

    const proposicoes = (data.dados || []).map((p) => ({
      id: p.id,
      siglaTipo: p.siglaTipo,
      numero: p.numero,
      ano: p.ano,
      ementa: p.ementa,
      uri: p.uri,
      dataApresentacao: p.dataApresentacao,
      descricaoTipo: p.descricaoTipo,
      ementaDetalhada: p.ementaDetalhada || null,
      status: p.statusProposicao || null,
    }));

    res.json({
      dados: proposicoes,
      links: data.links || [],
    });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/camara/proposicoes/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const data = await getCachedJson(`${CAMARA_BASE}/proposicoes/${id}`, {
      headers: { Accept: "application/json" },
    });

    res.json(data.dados);
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/feed", async (req, res) => {
  try {
    const url = new URL(`${CAMARA_BASE}/deputados`);
    url.searchParams.set("itens", "6");
    url.searchParams.set("pagina", "1");
    url.searchParams.set("ordem", "ASC");
    url.searchParams.set("ordenarPor", "nome");

    const data = await getCachedJson(url.toString(), {
      headers: { Accept: "application/json" },
    });

    const base = (data.dados || []).map((dep, index) => ({
      id: `feed-${dep.id}`,
      tipo: "parlamentar",
      origem: "camara",
      deputadoId: dep.id,
      nome: dep.nome,
      partido: dep.siglaPartido,
      uf: dep.siglaUf,
      foto: dep.urlFoto,
      texto: `Perfil disponível para consulta de dados reais do parlamentar ${dep.nome}.`,
      tempo: `${index + 1} item`,
      etiqueta: "Dados reais",
    }));

    res.json({ dados: base });
  } catch (error) {
    res.status(500).json({ erro: error.message });
  }
});

app.get("/api/transparencia/info", (req, res) => {
  res.json({
    status: TRANSP_TOKEN ? "token_configurado" : "token_ausente",
    mensagem: TRANSP_TOKEN
      ? "Backend pronto para chamadas autenticadas ao Portal da Transparência."
      : "Defina TRANSP_TOKEN no .env para usar esta integração.",
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
