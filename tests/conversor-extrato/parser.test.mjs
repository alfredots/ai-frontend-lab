import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { C, FIXTURES, PRIVADAS, listarAmostras, converterArquivo, caminhoEsperado, problemasDeSanidade } from './amostras.mjs';

// ---- regressão por arquivo: fixtures públicas (sintéticas) + amostras privadas (gitignored) ----
for (const [grupo, dir] of [['fixture', FIXTURES], ['privada', PRIVADAS]]) {
  for (const arquivo of listarAmostras(dir)) {
    test(`${grupo}: ${path.basename(arquivo)}`, () => {
      const r = converterArquivo(arquivo);
      const esperado = caminhoEsperado(arquivo);
      if (fs.existsSync(esperado)) {
        assert.equal(r.texto, fs.readFileSync(esperado, 'utf8').replace(/\n$/, ''));
        assert.deepEqual(r.skipped, [], 'linhas ignoradas');
      } else {
        assert.deepEqual(problemasDeSanidade(r), []);
      }
    });
  }
}

// ---- regras pontuais ----
test('fatura: ano inferido pelo vencimento, inclusive na virada de ano', () => {
  const ref = { ano: 2027, mes: 1 };
  assert.equal(C.inferirAno(12, ref), 2026);
  assert.equal(C.inferirAno(1, ref), 2027);
  assert.equal(C.inferirAno(2, ref), 2027, 'tolera 1 mês após o vencimento informado');
  assert.equal(C.inferirAno(3, ref), 2026);
});

test('fatura: parcela antiga recua o ano conforme a parcela atual', () => {
  assert.equal(C.inferirAno(5, { ano: 2026, mes: 12 }, 7), 2026);   // mai/26, parcela 7
  assert.equal(C.inferirAno(11, { ano: 2026, mes: 12 }, 14), 2025);  // nov/25, parcela 14 de 24
  assert.equal(C.inferirAno(10, { ano: 2027, mes: 2 }, 5), 2026);
});

test('valores: sinais e R$ em todas as posições', () => {
  for (const [entrada, esperado] of [
    ['loja 10,00', '10,00'], ['loja R$ 10,00', '10,00'], ['loja -R$ 10,00', '-10,00'],
    ['loja - R$ 1.234,56', '-1.234,56'], ['loja R$ -10,00', '-10,00'], ['loja 10,00-', '-10,00'],
    ['loja −10,00', '-10,00'],
  ]) assert.equal(C.lerValorFim(entrada).valor, esperado, entrada);
  assert.equal(C.lerValorFim('metrô*100000001'), null);
});

test('extrato: dd/mm no fim da descrição é data, não parcela', () => {
  assert.equal(C.extrairParcela('PIX RECEBIDO MARIA 11/12', { dataTransacao: '11/12/2026' }), null);
  assert.equal(C.extrairParcela('PIX ENVIADO 30/11', { dataTransacao: '01/12/2026' }), null);
  assert.equal(C.extrairParcela('LOJA 3/5', { dataTransacao: '12/12/2026' }).label, 'Parcela 3/5');
  assert.equal(C.extrairParcela('LOJA PARC 02/06').label, 'Parcela 2/6');
});

test('detecção: extrato com coluna de saldo não é confundido com txt formatado', () => {
  assert.equal(C.detectar('10/12/2026\tPIX X\t-150,00\t1.084,56'), 'extrato');
  assert.equal(C.detectar('10/12/2026;PIX X;Pix;150,00'), 'formatado');
  assert.equal(C.detectar('27 mai.    loja    R$ 1,00'), 'fatura');
  assert.equal(C.detectar('12 meses de assinatura 10,00'), 'extrato');
});

test('extrato: CSV exportado pelo banco (";", CRLF, UTF-8 duplo, sem milhar)', () => {
  const r = C.converter('27/11/2026;PIX QRS TomÃ¡s13/12;-7,50\r\n27/11/2026;FOLHA PAGAMENTO;8765,40\r\n');
  assert.equal(r.modo, 'extrato');
  assert.equal(r.texto, '\t27/11/2026\tPIX QRS Tomás13/12\t\t7,50\tItaú');
  assert.equal(r.foraDaPlanilha[0].valor, '-8.765,40');
  assert.deepEqual(r.skipped, []);
});

test('extrato: separador de mês do app ("dezembro 2026") é ignorado', () => {
  const r = C.converter('30/11/2026\nPIX X\n-1,00\ndezembro 2026\n03/12/2026\nPIX Y\n-2,00');
  assert.equal(r.linhas.length, 2);
  assert.equal(r.linhas[0].desc, 'PIX X');
  assert.deepEqual(r.skipped, []);
});

test('conciliação: confere lançamentos com as linhas de saldo e acusa divergência', () => {
  const ok = '26/11/2026\tSALDO ANTERIOR\t\t100,00\n27/11/2026\tPIX X\t-30,00\n27/11/2026\tSALDO TOTAL DISPONÍVEL DIA\t\t70,00';
  assert.equal(C.converter(ok).saldosConferidos, 1);
  assert.deepEqual(C.converter(ok).divergenciasSaldo, []);
  const errado = ok.replace('70,00', '75,00');
  assert.equal(C.converter(errado).divergenciasSaldo.length, 1);
});

test('planilha: fatura sai no bloco Cartão de crédito (F:L) com conta e parcela', () => {
  const r = C.converter('27 mai.\tloja\tR$ 450,00\nparcela 7 de 10\n28 nov.\temv metrô*1sao paulobra\tR$ 5,40', { ref: { ano: 2026, mes: 12 }, cabecalho: true });
  assert.equal(r.layout, 'cartao');
  assert.equal(r.colunaInicial, 'F');
  assert.equal(r.texto, [
    'Categoria\tData\tEstabelecimento\tDescrição / detalhe\tValor\tConta\tParcela',
    '\t27/05/2026\tloja\t\t450,00\tCartão de crédito\t7 de 10',
    'Transporte\t28/11/2026\temv metrô*1sao paulobra\t\t5,40\tCartão de crédito\t',
  ].join('\n'));
});

test('planilha: extrato sai no bloco Dinheiro/Pix (M:R) com a conta escolhida', () => {
  const r = C.converter('27/11/2026;APLICACAO COFRINHOS;-100,00\n27/11/2026;RESGATE COFRINHOS;50,00', { conta: 'Inter' });
  assert.equal(r.layout, 'pix');
  assert.equal(r.colunaInicial, 'M');
  assert.equal(r.texto, 'Renda fixa\t27/11/2026\tAPLICACAO COFRINHOS\t\t100,00\tInter\nCashback\t27/11/2026\tRESGATE COFRINHOS\t\t-50,00\tInter');
});

test('planilha: salário, fatura paga, rendimento e pagamento ficam fora (quebrariam a Conferência)', () => {
  const ext = C.converter('27/11/2026;FOLHA PAGAMENTO MENSAL;1000,00\n27/11/2026;FATURA PAGA X;-500,00\n27/11/2026;REND PAGO APLIC;0,10\n27/11/2026;PIX X;-1,00');
  assert.equal(ext.linhas.length, 1);
  assert.deepEqual(ext.foraDaPlanilha.map((l) => l.desc), ['FOLHA PAGAMENTO MENSAL', 'FATURA PAGA X', 'REND PAGO APLIC']);
  const fat = C.converter('05 jan.\tpagamento efetuado\t-R$ 100,00\n06 jan.\tloja\tR$ 1,00', { ref: { ano: 2027, mes: 1 } });
  assert.equal(fat.linhas.length, 1);
  assert.equal(fat.foraDaPlanilha.length, 1);
});

test('planilha: conciliação de saldo continua usando os lançamentos que ficaram fora', () => {
  const t = '26/11/2026\tSALDO ANTERIOR\t\t100,00\n27/11/2026\tFOLHA PAGAMENTO\t1.000,00\n27/11/2026\tPIX X\t-30,00\n27/11/2026\tSALDO TOTAL DISPONÍVEL DIA\t\t1.070,00';
  const r = C.converter(t);
  assert.equal(r.linhas.length, 1);
  assert.deepEqual(r.divergenciasSaldo, []);
});

test('categorias: regras genéricas, crédito só quando negativo, vazio quando incerto', () => {
  assert.equal(C.sugerirCategoria('99*sao paulobra', '10,00'), 'Transporte');
  assert.equal(C.sugerirCategoria('drogasil2395sao paulobra', '10,00'), 'Saúde');
  assert.equal(C.sugerirCategoria('mercadolivre*loja', '10,00'), '');
  assert.equal(C.sugerirCategoria('mercado do bairro', '10,00'), 'Supermercado');
  assert.equal(C.sugerirCategoria('credito ajuste', '-5,00'), 'Estorno');
  assert.equal(C.sugerirCategoria('credito ajuste', '5,00'), '');
  assert.equal(C.sugerirCategoria('oxxo sertorio', '10,00'), '');
});

test('planilha: parcela no extrato fica na descrição (bloco Pix não tem coluna Parcela)', () => {
  const r = C.converter('12/12/2026;Compra loja 3/5;-99,90');
  assert.equal(r.linhas[0].desc, 'Compra loja (3 de 5)');
});
