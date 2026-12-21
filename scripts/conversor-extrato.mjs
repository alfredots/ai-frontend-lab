#!/usr/bin/env node
// Converte um arquivo de extrato/fatura pela mesma lógica da página e mostra
// o resultado. Útil para depurar uma amostra (inclusive por agentes de IA).
//
//   node scripts/conversor-extrato.mjs <arquivo.txt> [--modo fatura|extrato|formatado] [--ref AAAA-MM] [--json] [--salvar-esperado]
//   pbpaste | node scripts/conversor-extrato.mjs - --ref 2026-12
import fs from 'node:fs';
import { C, opcoesDoNome, caminhoEsperado, problemasDeSanidade } from '../tests/conversor-extrato/amostras.mjs';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i === -1 ? undefined : args[i + 1]; };
const arquivo = args.find((a, i) => !a.startsWith('--') && !['--modo', '--ref'].includes(args[i - 1]));
if (!arquivo) {
  console.error('uso: node scripts/conversor-extrato.mjs <arquivo.txt|-> [--modo m] [--ref AAAA-MM] [--json] [--salvar-esperado]');
  process.exit(2);
}

const texto = fs.readFileSync(arquivo === '-' ? 0 : arquivo, 'utf8');
const opts = arquivo === '-' ? {} : opcoesDoNome(arquivo);
if (flag('--modo')) opts.modo = flag('--modo');
if (flag('--ref')) { const [ano, mes] = flag('--ref').split('-').map(Number); opts.ref = { ano, mes }; }

const r = C.converter(texto, opts);

if (args.includes('--json')) {
  console.log(JSON.stringify({ ...r, problemas: problemasDeSanidade(r) }, null, 2));
} else {
  console.log(r.texto);
  console.error(`\n# modo: ${r.nomeModo} | colar em: bloco "${r.bloco}", coluna ${r.colunaInicial}` +
    ` | lançamentos: ${r.linhas.length} | sem categoria: ${r.semCategoria} | parcelados: ${r.parcelas}` +
    ` | saídas: ${C.formatarMoeda(r.saidas)} | entradas: ${C.formatarMoeda(r.entradas)}` +
    (r.saldosConferidos ? ` | saldos conferidos: ${r.saldosConferidos}` : ''));
  for (const l of r.foraDaPlanilha) console.error(`# fora da planilha: ${l.data} ${l.desc} ${l.valor} (${l.motivo})`);
  for (const p of problemasDeSanidade(r)) console.error('# ⚠ ' + p);
}

if (args.includes('--salvar-esperado')) {
  if (arquivo === '-') { console.error('--salvar-esperado precisa de um arquivo'); process.exit(2); }
  fs.writeFileSync(caminhoEsperado(arquivo), r.texto + '\n');
  console.error('# salvo em ' + caminhoEsperado(arquivo));
}
