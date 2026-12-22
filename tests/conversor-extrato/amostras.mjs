// Utilitários compartilhados pelo teste e pela CLI: lê amostras seguindo a
// convenção de nomes descrita em amostras-privadas/README.md.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const C = require('../../conversor-extrato/parser.js');

export const DIR = path.dirname(new URL(import.meta.url).pathname);
export const FIXTURES = path.join(DIR, 'fixtures');
export const PRIVADAS = path.join(DIR, 'amostras-privadas');

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Opções de conversão a partir do nome do arquivo. Só o vencimento vem do nome
 * ("2026-12" ou "dez-2026"); o modo é detectado automaticamente, como na página.
 */
export function opcoesDoNome(arquivo) {
  const nome = path.basename(arquivo).toLowerCase();
  let m = nome.match(/(\d{4})-(\d{2})/);
  if (m) return { ref: { ano: +m[1], mes: +m[2] } };
  m = nome.match(new RegExp('(' + MESES.join('|') + ')[a-zç]*[-_ ]?(\\d{4})'));
  if (m) return { ref: { ano: +m[2], mes: MESES.indexOf(m[1]) + 1 } };
  return {};
}

export function converterArquivo(arquivo) {
  return C.converter(fs.readFileSync(arquivo, 'utf8'), opcoesDoNome(arquivo));
}

export function caminhoEsperado(arquivo) {
  return arquivo.replace(/\.txt$/, '') + '.esperado.tsv';
}

export function listarAmostras(dir) {
  if (!fs.existsSync(dir)) return [];
  // qualquer arquivo de texto (com ou sem .txt), exceto README, .gitignore e as saídas esperadas
  return fs.readdirSync(dir)
    .filter((f) => !f.startsWith('.') && !/\.(md|tsv|json)$/i.test(f))
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .sort().map((f) => path.join(dir, f));
}

// Categorias válidas da planilha (aba Categorias + linhas do resumo de receitas/investimentos)
export const CATEGORIAS = new Set([
  'Aluguel', 'Contas da casa', 'Casa (móveis e reformas)', 'Supermercado', 'Transporte', 'Saúde', 'Educação',
  'Vestuário', 'Eletrônicos', 'Presentes e eventos', 'Viagens', 'Pessoal', 'Lazer', 'Restaurante', 'Outros',
  'Custos da compra', 'Crédito', 'Cashback', 'Estorno', 'Ação', 'FII', 'ETF', 'BDR', 'Tesouro Direto', 'Renda fixa',
  'Previdência privada', 'Criptomoeda', 'Outros investimentos', 'Reserva Entrada', 'Reserva Emergência',
]);
export const CONTAS = new Set(['Itaú', 'Inter', 'Nubank', 'Flash', 'Cartão de crédito', 'Dinheiro']);

/** Problemas de sanidade de uma conversão (lista vazia = ok). */
export function problemasDeSanidade(r) {
  const p = [];
  if (r.linhas.length === 0) p.push('nenhum lançamento reconhecido');
  for (const d of r.divergenciasSaldo || []) p.push('conciliação: ' + d);
  for (const s of r.skipped) p.push('linha ignorada: ' + s);
  for (const l of r.linhas) {
    const [d, m, a] = l.data.split('/').map(Number);
    const dt = new Date(a, m - 1, d);
    if (dt.getDate() !== d || dt.getMonth() !== m - 1) p.push(`data inválida: ${l.data} (${l.desc})`);
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+),\d{2}$/.test(l.valor)) p.push(`valor mal formado: ${l.valor} (${l.desc})`);
    if (!l.desc.trim()) p.push(`descrição vazia em ${l.data}`);
    if (/R\$/.test(l.desc)) p.push(`"R$" sobrou na descrição: ${l.desc}`);
    if (l.categoria && !CATEGORIAS.has(l.categoria)) p.push(`categoria fora da lista da planilha: ${l.categoria}`);
    if (!CONTAS.has(l.conta)) p.push(`conta fora da lista da planilha: ${l.conta}`);
    if (l.parcela && !/^\d+ de \d+$/.test(l.parcela)) p.push(`parcela mal formada: ${l.parcela}`);
  }
  return p;
}
