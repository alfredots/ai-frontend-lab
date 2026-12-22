/*
 * Conversor de extrato / fatura — lógica de parsing (sem DOM).
 *
 * Usado pelo index.html (window.ConversorExtrato) e pelos testes/CLI em Node
 * (module.exports). A saída segue os blocos das abas mensais da planilha de
 * orçamento: "Cartão de crédito" (fatura) e "Dinheiro/Pix" (extrato); veja LAYOUTS.
 * Convenção de sinal: saídas/compras positivas, entradas/créditos negativos.
 */
(function (root) {
  'use strict';

  const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
  const MES_SRC = '(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*';

  // Valor monetário: aceita "1.234,56", "-150,00", "R$ 10,00", "-R$ 10,00",
  // "- R$ 10,00", "R$ -10,00" e "10,00-".
  const VALOR_SRC = '([-−–+]\\s*)?(?:R\\$\\s*)?([-−–+]\\s*)?((?:\\d{1,3}(?:\\.\\d{3})+|\\d+),\\d{2})(\\s*-)?';
  const RE_VALOR_LINHA = new RegExp('^' + VALOR_SRC + '$', 'i');
  const RE_VALOR_FIM = new RegExp('(?:^|\\s)' + VALOR_SRC + '\\s*$', 'i');
  const RE_DOIS_VALORES_FIM = new RegExp('(?:^|\\s)' + VALOR_SRC + '\\s+' + VALOR_SRC + '\\s*$', 'i');

  const RE_DATA_EXTRATO = /^(\d{2})\/(\d{2})\/(\d{4})/;
  const RE_DATA_FATURA = new RegExp('^(\\d{1,2})\\s*(?:de\\s+)?' + MES_SRC + '\\.?(?=\\s|$)\\s*(.*)$', 'i');
  const RE_CABECALHO = /^data\b.*\b(lan[cç]amento|valor|descri[cç][aã]o|estabelecimento)/i;
  // separador de mês que o app insere entre os lançamentos ("dezembro 2026")
  const RE_SEPARADOR_MES = /^(janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(\s+(de\s+)?\d{4})?$/i;

  // ---------- texto ----------

  /** Corrige texto UTF-8 decodificado duas vezes (ex.: "TomÃ¡s" → "Tomás"), comum no CSV exportado pelo banco. */
  function corrigirAcentos(linha) {
    if (!/[\u00C2\u00C3][\u0080-\u00BF]/.test(linha)) return linha;
    try { return decodeURIComponent(escape(linha)); } catch (e) { return linha; }
  }

  function normalizarTexto(texto) {
    return String(texto).replace(/\r\n?/g, '\n').split('\n').map(corrigirAcentos).join('\n');
  }

  function isLinhaIgnoravel(linha) {
    return RE_CABECALHO.test(linha) || RE_SEPARADOR_MES.test(linha);
  }

  // ---------- valores ----------

  function valorDeMatch(m, offset) {
    const o = offset || 0;
    const negativo = /[-−–]/.test(m[o + 1] || '') || /[-−–]/.test(m[o + 2] || '') || !!m[o + 4];
    return (negativo ? '-' : '') + normalizarMilhar(m[o + 3]);
  }

  /** "1234,56" e "1.234,56" → "1.234,56" (o CSV do banco vem sem separador de milhar). */
  function normalizarMilhar(numero) {
    const [inteiro, centavos] = numero.replace(/\./g, '').split(',');
    return inteiro.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + centavos;
  }

  /** Valor da linha inteira ("-R$ 10,00") ou null. */
  function lerValorLinha(texto) {
    const m = texto.trim().match(RE_VALOR_LINHA);
    return m ? valorDeMatch(m) : null;
  }

  /** Valor no fim da linha: { valor, resto } ou null. Com saldo=true, "valor saldo" no fim usa o primeiro. */
  function lerValorFim(texto, { saldo = false } = {}) {
    if (saldo) {
      const m2 = texto.match(RE_DOIS_VALORES_FIM);
      if (m2) return { valor: valorDeMatch(m2), resto: texto.slice(0, m2.index).trim() };
    }
    const m = texto.match(RE_VALOR_FIM);
    if (!m) return null;
    return { valor: valorDeMatch(m), resto: texto.slice(0, m.index).trim() };
  }

  function flipSinal(valor) {
    valor = valor.trim();
    return valor.startsWith('-') ? valor.slice(1) : '-' + valor;
  }

  function paraNumero(valorStr) {
    const n = parseFloat(String(valorStr).replace(/\./g, '').replace(',', '.'));
    return isNaN(n) ? 0 : n;
  }

  function formatarMoeda(n) {
    return 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // ---------- parcelas ----------

  function isLinhaParcela(texto) {
    return /^parcela\s+\d+\s+de\s+\d+\s*$/i.test(texto.trim());
  }

  function parcela(atual, total, descricaoLimpa) {
    return { atual, total, label: `Parcela ${atual}/${total}`, descricaoLimpa };
  }

  /**
   * Extrai a parcela de uma descrição. Em extratos, "NOME 11/12" costuma ser a
   * data da transação (ex.: PIX); passe dataTransacao (dd/mm/aaaa) para que um
   * "dd/mm" do mesmo mês (ou do anterior) não seja lido como parcela.
   */
  function extrairParcela(texto, { dataTransacao } = {}) {
    if (!texto) return null;
    const t = texto.trim();
    let m;

    if ((m = t.match(/^parcela\s+(\d+)\s+de\s+(\d+)\s*$/i))) return parcela(+m[1], +m[2], '');

    if ((m = t.match(/\(?\s*parc(?:ela)?\.?\s*(\d+)\s*(?:\/|de)\s*(\d+)\s*\)?/i))) {
      return parcela(+m[1], +m[2], t.replace(m[0], ' ').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim());
    }

    if ((m = t.match(/\((\d{1,2})\s*\/\s*(\d{1,2})\)\s*$/)) && +m[1] >= 1 && +m[1] <= +m[2] && +m[2] <= 48) {
      return parcela(+m[1], +m[2], t.slice(0, m.index).trim());
    }

    if ((m = t.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})\s*$/)) && +m[1] >= 1 && +m[1] <= +m[2] && +m[2] <= 48) {
      if (dataTransacao && pareceDataDaTransacao(+m[1], +m[2], dataTransacao)) return null;
      return parcela(+m[1], +m[2], t.slice(0, m.index).trim());
    }

    return null;
  }

  function pareceDataDaTransacao(dia, mes, dataTransacao) {
    const mt = +dataTransacao.split('/')[1];
    const mesAnterior = mt === 1 ? 12 : mt - 1;
    return dia >= 1 && dia <= 31 && (mes === mt || mes === mesAnterior);
  }

  function resolverParcela(desc, parcelaExtra, opts) {
    let descFinal = desc;
    let info = parcelaExtra || null;
    const daDesc = extrairParcela(desc, opts);
    if (daDesc) {
      if (daDesc.descricaoLimpa) descFinal = daDesc.descricaoLimpa;
      if (!info) info = daDesc;
    }
    descFinal = descFinal.replace(/[\s\-–]+$/, '').trim();
    return { desc: descFinal, parcela: info };
  }

  // "7 de 10" e não "7/10": planilhas convertem "7/10" em data ao colar
  function textoParcela(info) {
    return info ? `${info.atual} de ${info.total}` : '';
  }

  // ---------- datas da fatura ----------

  /**
   * A fatura só traz dia e mês. O ano é inferido a partir do mês de referência
   * (vencimento) da fatura: a compra é a mais recente possível que não seja
   * posterior a ref + 1 mês. Para parcelas, a fatura mostra a data da compra
   * original, então o limite recua (parcela atual - 1) meses.
   */
  function inferirAno(mes, ref, parcelaAtual) {
    const recuo = Math.max(0, (parcelaAtual || 1) - 1);
    const limite = ref.ano * 12 + (ref.mes - 1) + 1 - recuo;
    return Math.floor((limite - (mes - 1)) / 12);
  }

  function normalizarRef(ref) {
    if (ref && typeof ref === 'object') return { ano: +ref.ano, mes: +ref.mes || 12 };
    if (ref) return { ano: +ref, mes: 12 };
    const hoje = new Date();
    return { ano: hoje.getFullYear(), mes: hoje.getMonth() + 1 };
  }

  // ---------- detecção ----------

  function isFormatado(texto) {
    return texto.split('\n').some((linha) => {
      const partes = linha.trim().split(/[\t;]+/).map((p) => p.trim()).filter(Boolean);
      return partes.length >= 4
        && /^\d{2}\/\d{2}\/\d{4}$/.test(partes[0])
        && lerValorLinha(partes[partes.length - 1]) !== null
        // a coluna antes do valor é o tipo (texto); se for outro valor, é extrato com saldo
        && lerValorLinha(partes[partes.length - 2]) === null;
    });
  }

  function detectar(texto) {
    if (isFormatado(texto)) return 'formatado';
    if (/^\s*\d{2}\/\d{2}\/\d{4}/m.test(texto)) return 'extrato';
    if (new RegExp('^\\s*\\d{1,2}\\s*(?:de\\s+)?' + MES_SRC + '\\.?(?=\\s|$)', 'im').test(texto)) return 'fatura';
    return 'extrato';
  }

  // ---------- parsers ----------

  function limparSemicolon(valor) {
    return valor.replace(/^;+|;+$/g, '').trim();
  }

  /**
   * Sugestão de categoria (nomes da aba "Categorias" e do resumo da planilha).
   * Só regras genéricas e de alta precisão; sem correspondência, fica vazia
   * para o usuário escolher. A primeira regra que casar vence.
   */
  const REGRAS_CATEGORIA = [
    ['Renda fixa', /\bAPLICACAO COFRINHOS\b/i],
    ['Cashback', /\bRESGATE COFRINHOS\b/i],
    ['Estorno', /\b(estorno|cancelamento)\b/i],
    ['Estorno', /\bcr[eé]dito\b/i, { negativo: true }],
    ['Transporte', /metr[oô]|^99|\b99\*|99negocia|99app|\buber\b|^pop \d|\btaxi\b|autopass|cptm|sptrans|bilhete [uú]nico/i],
    ['Restaurante', /\bifd ?\*|ifood|rappi|padaria|panifica|restaurante|lanchonete|burger|pizz|sushi|churrasc/i],
    ['Saúde', /drogaria|drogasil|droga ?raia|\bdroga|farm[aá]cia|pague menos|hospital|cl[ií]nica|laborat[oó]rio|smart ?fit|academia|gympass|wellhub/i],
    ['Supermercado', /supermerc|\bmercado(?!\s*livre|\s*pago|livre|pago)|atacad|assa[ií]|carrefour|p[aã]o de a[cç][uú]car|hortifruti|sacol[aã]o/i],
    ['Educação', /anthropic|openai|chatgpt|microsoft|udemy|alura|coursera|editora|livraria/i],
    ['Lazer', /hbo ?max|helphbomax|netflix|spotify|disney|prime ?video|ticketmaster|sympla|shotgun|ingresso|cinema/i],
    ['Contas da casa', /\benel\b|sabesp|comg[aá]s|\bclaro\b|\bvivo\b|telef[oô]nica/i],
    ['Pessoal', /barbear|barbearia|cabeleirei|sal[aã]o de beleza/i],
    ['Vestuário', /lavanderia/i],
  ];

  function sugerirCategoria(desc, valor) {
    const negativo = String(valor || '').trim().startsWith('-');
    for (const [categoria, re, cond] of REGRAS_CATEGORIA) {
      if (cond && cond.negativo && !negativo) continue;
      if (re.test(desc)) return categoria;
    }
    return '';
  }

  /**
   * Lançamentos do extrato que não entram no bloco Dinheiro/Pix da planilha:
   * o salário vai em Receitas (valor manual), o pagamento da fatura já está
   * detalhado no bloco do cartão e rendimentos vão em Receitas. Incluí-los
   * quebraria a célula de Conferência da planilha.
   */
  const FORA_DA_PLANILHA = [
    ['pix', /\bFOLHA PAG/i, 'salário: lance em Receitas › Salário'],
    ['pix', /\bFATURA PAGA\b|\bPAGTO FATURA\b|\bPAG FATURA\b/i, 'pagamento da fatura: já está detalhado no bloco do cartão'],
    ['pix', /\bREND PAGO\b|\bRENDIMENTO/i, 'rendimento: lance em Receitas › Rendimentos aplicações'],
    ['cartao', /^pagamento\b|\bpagto\b|pagamento (efetuado|recebido)/i, 'pagamento da fatura anterior: não é despesa'],
  ];

  function motivoForaDaPlanilha(desc, layout) {
    for (const [onde, re, motivo] of FORA_DA_PLANILHA) if (onde === layout && re.test(desc)) return motivo;
    return null;
  }

  function isLinhaSaldo(desc) {
    return /^saldo\b|\bsaldo\s+(do\s+dia|anterior|final|total|dispon)/i.test(desc);
  }

  function parseFormatado(texto) {
    const out = [];
    const skipped = [];
    for (const linhaRaw of normalizarTexto(texto).split('\n')) {
      const linha = linhaRaw.trim();
      if (!linha || isLinhaIgnoravel(linha)) continue;
      const partes = linha.split(/[\t;]+/).map(limparSemicolon).filter(Boolean);
      const valor = partes.length >= 4 ? lerValorLinha(partes[partes.length - 1]) : null;
      if (!valor || !/^\d{2}\/\d{2}\/\d{4}$/.test(partes[0])) { skipped.push(linha); continue; }

      let tipo, desc, info = null;
      if (partes.length >= 5) {
        info = extrairParcela(partes[partes.length - 2]) || extrairParcela('(' + partes[partes.length - 2] + ')');
        tipo = partes[partes.length - 3];
        desc = partes.slice(1, partes.length - 3).join(' ').trim();
      } else {
        tipo = partes[partes.length - 2];
        desc = partes.slice(1, partes.length - 2).join(' ').trim();
        // saída antiga do conversor: "loja (7/10)"
        const m = desc.match(/\s*\((\d{1,2})\/(\d{1,2})\)\s*$/);
        if (m && +m[1] <= +m[2]) { info = parcela(+m[1], +m[2], ''); desc = desc.slice(0, m.index).trim(); }
      }
      if (!desc) { skipped.push(linha); continue; }
      out.push({ data: partes[0], desc, tipo, parcela: textoParcela(info), valor });
    }
    return { out, skipped };
  }

  function parseExtrato(texto) {
    // agrupa em blocos: cada bloco começa numa linha com data (suporta
    // "data descrição valor" na mesma linha ou cada campo numa linha, como
    // ao colar do app do banco)
    const blocos = [];
    let atual = null;
    // o CSV exportado pelo banco usa "data;descrição;valor"
    for (const linha of normalizarTexto(texto).split('\n').map((l) => l.replace(/;/g, '\t').trim())) {
      if (!linha || isLinhaIgnoravel(linha)) continue;
      if (RE_DATA_EXTRATO.test(linha)) {
        if (atual) blocos.push(atual);
        atual = [linha];
      } else if (atual) {
        atual.push(linha);
      } else {
        blocos.push([linha]);
      }
    }
    if (atual) blocos.push(atual);

    const out = [];
    const skipped = [];
    const saldos = []; // { data, valor, apos }: saldo informado pelo banco após out[apos - 1]

    for (const bloco of blocos) {
      const primeira = bloco[0];
      const md = primeira.match(RE_DATA_EXTRATO);
      if (!md) { bloco.forEach((l) => skipped.push(l)); continue; }
      const data = md[0];

      const restoPrimeira = primeira.slice(md[0].length).replace(/\t/g, ' ').trim();
      const resto = [];
      let parcelaExtra = null;
      for (const parte of (restoPrimeira ? [restoPrimeira] : []).concat(bloco.slice(1))) {
        if (isLinhaParcela(parte)) parcelaExtra = extrairParcela(parte);
        else resto.push(limparSemicolon(parte.replace(/\t/g, ' ')));
      }
      if (resto.length === 0) { skipped.push(primeira); continue; }

      let valorRaw = null;
      let descParts;
      // linhas que são só valor: a primeira é o lançamento, as seguintes (saldo) são ignoradas
      const idxValores = resto.map((l, i) => (lerValorLinha(l) !== null ? i : -1)).filter((i) => i > 0 || (i === 0 && resto.length === 1));
      if (idxValores.length) {
        valorRaw = lerValorLinha(resto[idxValores[0]]);
        descParts = resto.filter((_, i) => !idxValores.includes(i));
      } else {
        const fim = lerValorFim(resto[resto.length - 1], { saldo: true });
        if (!fim) { bloco.forEach((l) => skipped.push(l)); continue; }
        valorRaw = fim.valor;
        descParts = resto.slice(0, -1).concat(fim.resto ? [fim.resto] : []);
      }

      const desc = limparSemicolon(descParts.join(' ').replace(/\s+/g, ' ').trim());
      if (desc && isLinhaSaldo(desc)) {
        saldos.push({ data, desc, valor: valorRaw, apos: out.length });
        continue;
      }
      if (!desc) { bloco.forEach((l) => skipped.push(l)); continue; }

      const r = resolverParcela(desc, parcelaExtra, { dataTransacao: data });
      out.push({
        data,
        desc: r.desc,
        tipo: 'Extrato',
        parcela: textoParcela(r.parcela),
        valor: flipSinal(valorRaw),
      });
    }
    return { out, skipped, saldos };
  }

  /**
   * Confere os lançamentos contra as linhas de saldo do extrato (quando o texto
   * colado as tem): saldo anterior - saídas + entradas deve dar o próximo saldo.
   * Retorna uma lista de divergências (vazia = bate).
   */
  function conciliarSaldos(linhas, saldos) {
    const divergencias = [];
    if (!saldos || saldos.length < 2) return divergencias;
    for (let i = 1; i < saldos.length; i++) {
      let esperado = paraNumero(saldos[i - 1].valor);
      for (let j = saldos[i - 1].apos; j < saldos[i].apos; j++) esperado -= paraNumero(linhas[j].valor);
      const informado = paraNumero(saldos[i].valor);
      if (Math.abs(esperado - informado) > 0.005) {
        divergencias.push(`saldo de ${saldos[i].data}: banco informa ${saldos[i].valor}, lançamentos somam ${formatarMoeda(esperado)}`);
      }
    }
    return divergencias;
  }

  function parseFatura(texto, refEntrada) {
    const ref = normalizarRef(refEntrada);
    const blocos = [];
    let atual = null;
    for (const linha of normalizarTexto(texto).split('\n').map((l) => l.trim())) {
      if (!linha || isLinhaIgnoravel(linha)) continue;
      const md = linha.match(RE_DATA_FATURA);
      if (md) {
        if (atual) blocos.push(atual);
        atual = { dia: +md[1], mes: MESES[md[2].toLowerCase()], rotulo: linha.slice(0, linha.length - md[3].length).trim(), linhas: md[3] ? [md[3].trim()] : [] };
      } else if (atual) {
        atual.linhas.push(linha);
      } else {
        blocos.push({ dia: null, linhas: [linha] });
      }
    }
    if (atual) blocos.push(atual);

    const out = [];
    const skipped = [];

    for (const bloco of blocos) {
      if (!bloco.dia) { bloco.linhas.forEach((l) => skipped.push(l)); continue; }

      let parcelaExtra = null;
      const conteudo = [];
      for (const linha of bloco.linhas) {
        if (isLinhaParcela(linha)) parcelaExtra = extrairParcela(linha);
        else conteudo.push(linha);
      }
      if (conteudo.length === 0) { skipped.push(bloco.rotulo); continue; }

      let valorRaw = null;
      let descParts = [];
      for (let i = conteudo.length - 1; i >= 0; i--) {
        const fim = lerValorFim(conteudo[i]);
        if (fim) {
          valorRaw = fim.valor;
          descParts = conteudo.slice(0, i).concat(fim.resto ? [fim.resto] : []);
          break;
        }
      }
      if (!valorRaw) { bloco.linhas.forEach((l) => skipped.push(l)); continue; }

      const descBruta = descParts.join(' ').replace(/\s+/g, ' ').trim();
      if (!descBruta) { skipped.push(bloco.rotulo + ' ' + bloco.linhas.join(' ')); continue; }

      const r = resolverParcela(descBruta, parcelaExtra);
      const ano = inferirAno(bloco.mes, ref, r.parcela && r.parcela.atual);
      const virtual = /\bvirtual\b/i.test(r.desc);
      const tipo = r.parcela ? 'Parcelado' : virtual ? 'Virtual recorrente' : 'Físico';
      const estabelecimento = r.desc.replace(/\s*\bvirtual\b\s*/i, ' ').replace(/\s+/g, ' ').trim();

      out.push({
        data: String(bloco.dia).padStart(2, '0') + '/' + String(bloco.mes).padStart(2, '0') + '/' + ano,
        desc: estabelecimento,
        tipo,
        parcela: textoParcela(r.parcela),
        valor: valorRaw,
      });
    }
    return { out, skipped };
  }

  // ---------- orquestração ----------

  const NOMES_MODO = { extrato: 'extrato conta corrente', fatura: 'fatura de cartão', formatado: 'txt com ponto e vírgula' };
  const TIPOS_CARTAO = ['Físico', 'Virtual recorrente', 'Parcelado'];

  /**
   * Colunas dos blocos das abas mensais (AAAA = "DEZ 2026" etc.). A saída é
   * colada a partir da coluna Categoria do bloco, na primeira linha livre.
   */
  const LAYOUTS = {
    cartao: {
      nome: 'Cartão de crédito',
      colunaInicial: 'F',
      colunas: ['Categoria', 'Data', 'Estabelecimento', 'Descrição / detalhe', 'Valor', 'Conta', 'Parcela'],
      linha: (l) => [l.categoria, l.data, l.desc, '', l.valor, l.conta, l.parcela],
    },
    pix: {
      nome: 'Dinheiro/Pix',
      colunaInicial: 'M',
      colunas: ['Categoria', 'Data', 'Estabelecimento', 'Descrição / detalhe', 'Valor', 'Conta'],
      linha: (l) => [l.categoria, l.data, l.desc, '', l.valor, l.conta],
    },
  };
  const CONTA_CARTAO = 'Cartão de crédito';
  const CONTA_PADRAO_EXTRATO = 'Itaú';

  function formatarSaida(linhas, { layout = 'pix', cabecalho = false } = {}) {
    const L = LAYOUTS[layout];
    const rows = linhas.map((l) => L.linha(l).map((v) => String(v || '').trim()).join('\t'));
    if (cabecalho) rows.unshift(L.colunas.join('\t'));
    return rows.join('\n');
  }

  /**
   * Ponto de entrada único (UI, CLI e testes).
   * @param {string} texto
   * @param {{modo?: 'auto'|'extrato'|'fatura'|'formatado', ref?: {ano:number, mes:number}, cabecalho?: boolean, conta?: string}} opts
   *   conta: conta do extrato na coluna Conta (padrão "Itaú"); a fatura sai sempre como "Cartão de crédito".
   */
  function converter(texto, { modo = 'auto', ref, cabecalho = false, conta = CONTA_PADRAO_EXTRATO } = {}) {
    const modoFinal = modo === 'auto' ? detectar(texto) : modo;
    const { out, skipped, saldos } = modoFinal === 'extrato' ? parseExtrato(texto)
      : modoFinal === 'fatura' ? parseFatura(texto, ref)
      : parseFormatado(texto);

    const layout = modoFinal === 'fatura'
      || (modoFinal === 'formatado' && out.length && out.every((l) => TIPOS_CARTAO.includes(l.tipo)))
      ? 'cartao' : 'pix';

    // a conciliação usa todos os lançamentos, inclusive os que não vão para a planilha
    const divergenciasSaldo = conciliarSaldos(out, saldos);

    const linhas = [];
    const foraDaPlanilha = [];
    for (const l of out) {
      const motivo = motivoForaDaPlanilha(l.desc, layout);
      if (motivo) { foraDaPlanilha.push({ ...l, motivo }); continue; }
      // o bloco Dinheiro/Pix não tem coluna Parcela: a parcela fica na descrição
      const desc = layout === 'pix' && l.parcela ? `${l.desc} (${l.parcela})` : l.desc;
      linhas.push({ ...l, desc, categoria: sugerirCategoria(l.desc, l.valor), conta: layout === 'cartao' ? CONTA_CARTAO : conta });
    }

    let entradas = 0;
    let saidas = 0;
    for (const l of linhas) {
      const n = paraNumero(l.valor);
      if (n < 0) entradas += -n; else saidas += n;
    }
    return {
      modo: modoFinal,
      nomeModo: NOMES_MODO[modoFinal],
      layout,
      bloco: LAYOUTS[layout].nome,
      colunaInicial: LAYOUTS[layout].colunaInicial,
      linhas,
      foraDaPlanilha,
      skipped,
      parcelas: linhas.filter((l) => l.parcela).length,
      semCategoria: linhas.filter((l) => !l.categoria).length,
      saldosConferidos: saldos && saldos.length >= 2 ? saldos.length - 1 : 0,
      divergenciasSaldo,
      entradas,
      saidas,
      texto: formatarSaida(linhas, { layout, cabecalho }),
    };
  }

  const api = {
    converter, detectar, normalizarTexto, parseExtrato, parseFatura, parseFormatado,
    extrairParcela, inferirAno, lerValorFim, lerValorLinha,
    formatarSaida, paraNumero, formatarMoeda, sugerirCategoria, LAYOUTS, CONTA_PADRAO_EXTRATO,
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ConversorExtrato = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
