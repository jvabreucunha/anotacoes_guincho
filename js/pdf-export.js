// Geração de PDFs (recibo de serviço e relatório) usando a biblioteca pdf-lib
// (js/vendor/pdf-lib.min.js). Este módulo só desenha: quem chama já entrega
// os textos formatados (datas, moeda) prontos para impressão.
(() => {
  'use strict';

  function cores(rgb) {
    return {
      navy900: rgb(10 / 255, 24 / 255, 48 / 255),
      gold500: rgb(198 / 255, 154 / 255, 61 / 255),
      gold400: rgb(221 / 255, 186 / 255, 113 / 255),
      textDark: rgb(10 / 255, 24 / 255, 48 / 255),
      textMuted: rgb(92 / 255, 107 / 255, 128 / 255),
      textOnDarkMuted: rgb(159 / 255, 176 / 255, 199 / 255),
      bgLight: rgb(242 / 255, 245 / 255, 250 / 255),
      branco: rgb(1, 1, 1),
    };
  }

  // Quebra um texto (respeitando quebras de linha já existentes) em linhas que
  // cabem em `larguraMax` pontos, para desenhar parágrafos com drawText linha a linha.
  function quebrarTexto(font, texto, tamanhoFonte, larguraMax) {
    const linhasFinais = [];
    String(texto).split('\n').forEach(linhaOriginal => {
      const palavras = linhaOriginal.split(/\s+/).filter(Boolean);
      if (palavras.length === 0) { linhasFinais.push(''); return; }
      let atual = '';
      palavras.forEach(palavra => {
        const tentativa = atual ? `${atual} ${palavra}` : palavra;
        if (atual && font.widthOfTextAtSize(tentativa, tamanhoFonte) > larguraMax) {
          linhasFinais.push(atual);
          atual = palavra;
        } else {
          atual = tentativa;
        }
      });
      if (atual) linhasFinais.push(atual);
    });
    return linhasFinais;
  }

  // Corta um texto de uma linha só (célula de tabela) adicionando "..." no fim,
  // pra nunca estourar a largura da coluna.
  function truncar(font, texto, tamanhoFonte, larguraMax) {
    if (larguraMax <= 0) return '';
    if (font.widthOfTextAtSize(texto, tamanhoFonte) <= larguraMax) return texto;
    let t = texto;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, tamanhoFonte) > larguraMax) {
      t = t.slice(0, -1);
    }
    return t.length <= 1 ? t : `${t}...`;
  }

  /**
   * Gera o PDF de um único serviço (recibo/orçamento), em A4 retrato.
   * @param {object} dados
   * @param {Uint8Array|null} dados.logoBytes - PNG da logo (opcional)
   * @param {string} dados.subtitulo - ex: "Gerado em 10/08/2026 14:32"
   * @param {{label:string, valor:string}[]} dados.campos - já filtrados (sem campos vazios)
   * @param {string|null} dados.descricaoTexto
   * @param {string} dados.valorLabel - ex: "Valor do frete"
   * @param {string} dados.valorTexto - ex: "R$ 250,00"
   */
  async function gerarBytesServico(dados) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const CORES = cores(rgb);
    const { logoBytes, subtitulo, campos, descricaoTexto, valorLabel, valorTexto } = dados;

    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const logoImage = logoBytes ? await pdfDoc.embedPng(logoBytes) : null;

    const largura = 595.28;
    const altura = 841.89;
    const margem = 44;
    const larguraConteudo = largura - margem * 2;

    let page = null;
    let y = 0;

    // Cria uma nova página; a primeira leva o cabeçalho completo (logo + título),
    // as demais (quando a descrição não cabe em uma página) levam um cabeçalho simples.
    function novaPagina(comCabecalhoPrincipal) {
      page = pdfDoc.addPage([largura, altura]);
      page.drawText('Documento gerado automaticamente pelo app Anotações Guincho — J Batista.', {
        x: margem, y: 30, size: 8, font: fontRegular, color: CORES.textMuted,
      });

      if (comCabecalhoPrincipal) {
        const alturaCabecalho = 96;
        page.drawRectangle({ x: 0, y: altura - alturaCabecalho, width: largura, height: alturaCabecalho, color: CORES.navy900 });
        page.drawRectangle({ x: 0, y: altura - alturaCabecalho - 4, width: largura, height: 4, color: CORES.gold500 });

        let logoLargura = 0;
        if (logoImage) {
          const alturaLogo = 56;
          logoLargura = (logoImage.width / logoImage.height) * alturaLogo;
          page.drawImage(logoImage, { x: margem, y: altura - alturaCabecalho / 2 - alturaLogo / 2, width: logoLargura, height: alturaLogo });
        }
        const xTitulo = margem + logoLargura + (logoImage ? 14 : 0);
        page.drawText('J BATISTA', { x: xTitulo, y: altura - 46, size: 20, font: fontBold, color: CORES.branco });
        page.drawText('GUINCHO 24 HORAS', { x: xTitulo, y: altura - 64, size: 9, font: fontBold, color: CORES.gold400 });

        y = altura - alturaCabecalho - 36;
        page.drawText('Serviço de Guincho', { x: margem, y, size: 17, font: fontBold, color: CORES.navy900 });
        y -= 16;
        page.drawText(subtitulo, { x: margem, y, size: 9, font: fontRegular, color: CORES.textMuted });
        y -= 30;
      } else {
        page.drawText('Serviço de Guincho (continuação)', { x: margem, y: altura - 28, size: 10, font: fontBold, color: CORES.textMuted });
        y = altura - 46;
      }
    }

    // Garante espaço para o próximo bloco antes de desenhar; se não couber, pagina.
    function garantirEspaco(alturaNecessaria) {
      if (y - alturaNecessaria < margem) novaPagina(false);
    }

    novaPagina(true);

    campos.forEach(campo => {
      garantirEspaco(36);
      page.drawText(campo.label.toUpperCase(), { x: margem, y, size: 8, font: fontBold, color: CORES.textMuted });
      y -= 14;
      page.drawText(String(campo.valor), { x: margem, y, size: 12, font: fontRegular, color: CORES.textDark });
      y -= 22;
    });

    if (descricaoTexto) {
      garantirEspaco(19);
      y -= 4;
      page.drawText('OBSERVAÇÕES', { x: margem, y, size: 8, font: fontBold, color: CORES.textMuted });
      y -= 15;
      quebrarTexto(fontRegular, descricaoTexto, 11, larguraConteudo).forEach(linha => {
        garantirEspaco(15);
        page.drawText(linha, { x: margem, y, size: 11, font: fontRegular, color: CORES.textDark });
        y -= 15;
      });
      y -= 8;
    }

    const alturaCaixa = 60;
    garantirEspaco(alturaCaixa + 6);
    y -= 6;
    page.drawRectangle({ x: margem, y: y - alturaCaixa, width: larguraConteudo, height: alturaCaixa, color: CORES.navy900 });
    page.drawText(valorLabel.toUpperCase(), { x: margem + 18, y: y - 24, size: 10, font: fontBold, color: CORES.textOnDarkMuted });
    page.drawText(valorTexto, { x: margem + 18, y: y - 47, size: 24, font: fontBold, color: CORES.gold400 });

    return pdfDoc.save();
  }

  /**
   * Gera o PDF de um relatório (vários serviços), em A4 paisagem, com paginação
   * automática, cabeçalho de tabela repetido e linha de total no final.
   * @param {object} dados
   * @param {Uint8Array|null} dados.logoBytes
   * @param {string} dados.subtitulo - ex: "Período: Mês atual · Gerado em 10/08/2026 14:32"
   * @param {{titulo:string, largura:number}[]} dados.colunas - largura em pontos (pt)
   * @param {Array<Array<string>>} dados.linhas - células já formatadas como texto
   * @param {number} dados.colunaValor - índice (0-based) da coluna alinhada à direita
   * @param {string} dados.totalTexto - ex: "R$ 3.347,00"
   * @param {string} dados.totalRotulo - ex: "TOTAL (13 serviços)"
   * @param {number[]} [dados.colunasValor] - várias colunas de moeda (substitui colunaValor)
   * @param {string[]} [dados.totaisTexto] - total de cada coluna em colunasValor; o último sai em destaque
   */
  async function gerarBytesRelatorio(dados) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const CORES = cores(rgb);
    const { logoBytes, subtitulo, colunas, linhas, colunaValor, totalTexto, totalRotulo } = dados;
    const colunasValor = dados.colunasValor || [colunaValor];
    const totaisTexto = dados.totaisTexto || [totalTexto];

    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const logoImage = logoBytes ? await pdfDoc.embedPng(logoBytes) : null;

    const largura = 841.89;
    const altura = 595.28;
    const margem = 36;
    const larguraConteudo = largura - margem * 2;
    const alturaLinhaMin = 20;
    const alturaCabecalhoTabela = 22;
    const rodapeReservado = 30;

    const xColunas = [];
    let acumulado = margem;
    colunas.forEach(c => { xColunas.push(acumulado); acumulado += c.largura; });

    let paginaAtual = null;
    let y = 0;

    function desenharCabecalhoTabela() {
      paginaAtual.drawRectangle({ x: margem, y: y - alturaCabecalhoTabela, width: larguraConteudo, height: alturaCabecalhoTabela, color: CORES.navy900 });
      colunas.forEach((c, i) => {
        const texto = truncar(fontBold, c.titulo, 9, c.largura - 10);
        const direita = colunasValor.includes(i);
        const xTexto = direita
          ? xColunas[i] + c.largura - 6 - fontBold.widthOfTextAtSize(texto, 9)
          : xColunas[i] + 6;
        paginaAtual.drawText(texto, { x: xTexto, y: y - alturaCabecalhoTabela + 7, size: 9, font: fontBold, color: CORES.branco });
      });
      y -= alturaCabecalhoTabela;
    }

    function novaPagina(comCabecalhoPrincipal) {
      paginaAtual = pdfDoc.addPage([largura, altura]);
      if (comCabecalhoPrincipal) {
        const alturaTopo = 78;
        paginaAtual.drawRectangle({ x: 0, y: altura - alturaTopo, width: largura, height: alturaTopo, color: CORES.navy900 });
        paginaAtual.drawRectangle({ x: 0, y: altura - alturaTopo - 3, width: largura, height: 3, color: CORES.gold500 });

        let logoLargura = 0;
        if (logoImage) {
          const alturaLogo = 42;
          logoLargura = (logoImage.width / logoImage.height) * alturaLogo;
          paginaAtual.drawImage(logoImage, { x: margem, y: altura - alturaTopo / 2 - alturaLogo / 2, width: logoLargura, height: alturaLogo });
        }
        const xTitulo = margem + logoLargura + (logoImage ? 12 : 0);
        paginaAtual.drawText('J BATISTA — Relatório de Serviços', { x: xTitulo, y: altura - 32, size: 15, font: fontBold, color: CORES.branco });
        paginaAtual.drawText(subtitulo, { x: xTitulo, y: altura - 48, size: 9, font: fontRegular, color: CORES.gold400 });

        y = altura - alturaTopo - 24;
      } else {
        paginaAtual.drawText('Relatório de Serviços (continuação)', { x: margem, y: altura - 28, size: 10, font: fontBold, color: CORES.textMuted });
        y = altura - 46;
      }
      desenharCabecalhoTabela();
    }

    novaPagina(true);

    const alturaLinhaBase = 12; // altura de cada linha de texto quebrado dentro da célula

    linhas.forEach((linha, indice) => {
      // Quebra o texto de cada célula (em vez de truncar com "..."), pra não
      // cortar descrições/endereços longos — a linha da tabela cresce conforme necessário.
      const linhasPorColuna = linha.map((valor, i) => {
        const c = colunas[i];
        const texto = valor == null ? '' : String(valor);
        return quebrarTexto(fontRegular, texto, 9, c.largura - 10);
      });
      const maiorNumeroLinhas = Math.max(1, ...linhasPorColuna.map(l => l.length));
      const alturaLinha = alturaLinhaMin + (maiorNumeroLinhas - 1) * alturaLinhaBase;

      if (y - alturaLinha < margem + rodapeReservado) novaPagina(false);

      if (indice % 2 === 1) {
        paginaAtual.drawRectangle({ x: margem, y: y - alturaLinha, width: larguraConteudo, height: alturaLinha, color: CORES.bgLight });
      }
      linhasPorColuna.forEach((linsColuna, i) => {
        const c = colunas[i];
        const direita = colunasValor.includes(i);
        linsColuna.forEach((textoLinha, li) => {
          const xTexto = direita
            ? xColunas[i] + c.largura - 6 - fontRegular.widthOfTextAtSize(textoLinha, 9)
            : xColunas[i] + 6;
          const yTexto = y - 14 - li * alturaLinhaBase;
          paginaAtual.drawText(textoLinha, { x: xTexto, y: yTexto, size: 9, font: fontRegular, color: CORES.textDark });
        });
      });
      y -= alturaLinha;
    });

    const alturaTotal = 26;
    if (y - alturaTotal < margem + rodapeReservado) novaPagina(false);

    paginaAtual.drawRectangle({ x: margem, y: y - alturaTotal, width: larguraConteudo, height: alturaTotal, color: CORES.navy900 });
    paginaAtual.drawText(totalRotulo, { x: margem + 10, y: y - alturaTotal + 8, size: 10, font: fontBold, color: CORES.branco });
    colunasValor.forEach((indiceColuna, k) => {
      const ehUltimo = k === colunasValor.length - 1;
      const tamanho = ehUltimo ? 11 : 9;
      const texto = totaisTexto[k];
      const colValor = colunas[indiceColuna];
      paginaAtual.drawText(texto, {
        x: xColunas[indiceColuna] + colValor.largura - 6 - fontBold.widthOfTextAtSize(texto, tamanho),
        y: y - alturaTotal + 8,
        size: tamanho,
        font: fontBold,
        color: ehUltimo ? CORES.gold400 : CORES.branco,
      });
    });

    const paginas = pdfDoc.getPages();
    paginas.forEach((p, i) => {
      p.drawText('Anotações Guincho — J Batista', { x: margem, y: margem - 16, size: 8, font: fontRegular, color: CORES.textMuted });
      const rotuloPagina = `Página ${i + 1} de ${paginas.length}`;
      p.drawText(rotuloPagina, {
        x: largura - margem - fontRegular.widthOfTextAtSize(rotuloPagina, 8),
        y: margem - 16,
        size: 8,
        font: fontRegular,
        color: CORES.textMuted,
      });
    });

    return pdfDoc.save();
  }

  // As fontes padrão do PDF (Helvetica) só aceitam o alfabeto WinAnsi (latim com acentos).
  // Qualquer outro caractere (emoji, por exemplo) vira "?" para não quebrar a geração.
  const WINANSI_EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
  function textoSeguro(texto) {
    return Array.from(String(texto == null ? '' : texto)).map(ch => {
      const cod = ch.charCodeAt(0);
      if (ch === '\n') return ch;
      if (cod >= 32 && cod <= 126) return ch;
      if (cod >= 160 && cod <= 255) return ch;
      return WINANSI_EXTRAS.includes(ch) ? ch : '?';
    }).join('');
  }

  async function embutirImagem(pdfDoc, bytes, tipo) {
    if (!bytes) return null;
    const tentativas = /png/i.test(tipo || '') ? ['png', 'jpg'] : ['jpg', 'png'];
    for (const t of tentativas) {
      try {
        return t === 'png' ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      } catch (e) { /* tenta o outro formato */ }
    }
    return null;
  }

  // Desenha a imagem inteira dentro da caixa (sem cortar), centralizada
  function desenharImagemContida(page, imagem, x, y, larguraCaixa, alturaCaixa) {
    const escala = Math.min(larguraCaixa / imagem.width, alturaCaixa / imagem.height);
    const w = imagem.width * escala;
    const h = imagem.height * escala;
    page.drawImage(imagem, { x: x + (larguraCaixa - w) / 2, y: y + (alturaCaixa - h) / 2, width: w, height: h });
  }

  /**
   * Gera o PDF do Laudo Preliminar de Assistência (checklist), A4 retrato.
   * Página 1: dados + assinaturas. Página 2: registro fotográfico.
   * @param {object} d
   * @param {Uint8Array|null} d.logoBytes
   * @param {{nome:string, endereco:string, cidade:string, telefone:string}} d.empresa
   * @param {string} d.numero - ex: "0007"
   * @param {'pendente'|'assinado'|'sem_assinatura'} d.status
   * @param {{label:string, valor:string, fracao:number}[][]} d.condutor - linhas de campos
   * @param {{label:string, valor:string, fracao:number}[][]} d.veiculo
   * @param {number|null} d.combustivelPct
   * @param {string} d.pneus - 'novos' | 'bons' | 'ruins' | ''
   * @param {{label:string, valor:string, fracao:number}[][]} d.ocorrencia
   * @param {string} d.pertences
   * @param {string} d.declaracao
   * @param {object} d.assCondutor - { bytes, nome, quando, local, motivo, observacao }
   * @param {object} d.assMotorista - { bytes, nome }
   * @param {string|null} d.hash
   * @param {{rotulo:string, bytes:Uint8Array|null, tipo:string}[]} d.fotos
   */
  async function gerarBytesLaudo(d) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const CORES = cores(rgb);
    const LARANJA = rgb(168 / 255, 85 / 255, 16 / 255);
    const LINHA = rgb(210 / 255, 217 / 255, 227 / 255);
    const VERMELHO = rgb(224 / 255, 71 / 255, 43 / 255);

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(`Laudo ${d.numero}`);
    pdfDoc.setAuthor(d.empresa.nome);
    const fonte = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const negrito = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const italico = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
    const logo = d.logoBytes ? await embutirImagem(pdfDoc, d.logoBytes, 'image/png') : null;

    const largura = 595.28;
    const altura = 841.89;
    const margem = 40;
    const larguraConteudo = largura - margem * 2;
    const paginas = [];

    const texto = (page, t, opcoes) => page.drawText(textoSeguro(t), opcoes);
    const centralizado = (page, t, yTexto, tamanho, f, cor) => {
      const s = textoSeguro(t);
      page.drawText(s, { x: (largura - f.widthOfTextAtSize(s, tamanho)) / 2, y: yTexto, size: tamanho, font: f, color: cor });
    };

    // Cabeçalho: logo + dados da empresa à esquerda, número do laudo à direita
    function cabecalho(page) {
      const alturaCab = 84;
      page.drawRectangle({ x: 0, y: altura - alturaCab, width: largura, height: alturaCab, color: CORES.navy900 });
      page.drawRectangle({ x: 0, y: altura - alturaCab - 2.5, width: largura, height: 2.5, color: CORES.gold500 });
      let xEmpresa = margem;
      if (logo) {
        const hLogo = 54;
        const wLogo = (logo.width / logo.height) * hLogo;
        page.drawImage(logo, { x: margem, y: altura - alturaCab / 2 - hLogo / 2, width: wLogo, height: hLogo });
        xEmpresa += wLogo + 14;
      }
      texto(page, d.empresa.nome.toUpperCase(), { x: xEmpresa, y: altura - 36, size: 15, font: negrito, color: CORES.branco });
      texto(page, d.empresa.endereco, { x: xEmpresa, y: altura - 52, size: 8, font: fonte, color: CORES.textOnDarkMuted });
      texto(page, `${d.empresa.cidade}  ·  ${d.empresa.telefone}`, { x: xEmpresa, y: altura - 63, size: 8, font: fonte, color: CORES.textOnDarkMuted });

      const rotulo = 'LAUDO Nº';
      texto(page, rotulo, { x: largura - margem - negrito.widthOfTextAtSize(textoSeguro(rotulo), 7.5), y: altura - 34, size: 7.5, font: negrito, color: CORES.textOnDarkMuted });
      texto(page, d.numero, { x: largura - margem - negrito.widthOfTextAtSize(d.numero, 22), y: altura - 58, size: 22, font: negrito, color: CORES.gold400 });
      return altura - alturaCab - 2.5;
    }

    function novaPagina() {
      const page = pdfDoc.addPage([largura, altura]);
      paginas.push(page);
      return page;
    }

    // ---------- Página 1 ----------
    let page = novaPagina();
    let y = cabecalho(page) - 30;
    centralizado(page, 'LAUDO PRELIMINAR DE ASSISTÊNCIA', y, 13, negrito, CORES.navy900);
    y -= 20;

    function secao(titulo) {
      y -= 4;
      texto(page, titulo.toUpperCase(), { x: margem, y, size: 8.5, font: negrito, color: CORES.navy900 });
      y -= 5;
      page.drawRectangle({ x: margem, y, width: larguraConteudo, height: 0.8, color: CORES.gold500 });
      y -= 13;
    }

    function linhaCampos(campos) {
      let x = margem;
      campos.forEach(c => {
        const w = larguraConteudo * c.fracao;
        texto(page, c.label.toUpperCase(), { x, y, size: 6.5, font: negrito, color: CORES.textMuted });
        const valor = truncar(fonte, textoSeguro(c.valor || '—'), 10, w - 8);
        page.drawText(valor, { x, y: y - 12.5, size: 10, font: fonte, color: CORES.textDark });
        x += w;
      });
      y -= 28;
    }

    secao('Condutor do veículo');
    d.condutor.forEach(linhaCampos);

    secao('Veículo');
    d.veiculo.forEach(linhaCampos);

    // Combustível (barra com marcas de 1/4) e pneus (caixas marcadas)
    const metade = larguraConteudo / 2;
    texto(page, 'COMBUSTÍVEL', { x: margem, y, size: 6.5, font: negrito, color: CORES.textMuted });
    texto(page, 'PNEUS', { x: margem + metade, y, size: 6.5, font: negrito, color: CORES.textMuted });
    const yBarra = y - 14;
    const wBarra = metade - 64;
    page.drawRectangle({ x: margem, y: yBarra, width: wBarra, height: 8, color: LINHA });
    if (d.combustivelPct != null) {
      const pct = Math.max(0, Math.min(100, d.combustivelPct));
      if (pct > 0) page.drawRectangle({ x: margem, y: yBarra, width: (wBarra * pct) / 100, height: 8, color: pct <= 10 ? VERMELHO : CORES.navy900 });
      [0.25, 0.5, 0.75].forEach(f => page.drawRectangle({ x: margem + wBarra * f - 0.5, y: yBarra, width: 1, height: 8, color: CORES.branco }));
      texto(page, `${pct}%`, { x: margem + wBarra + 8, y: yBarra, size: 10, font: negrito, color: CORES.textDark });
    }
    let xPneu = margem + metade;
    [['novos', 'Novos'], ['bons', 'Bons'], ['ruins', 'Ruins']].forEach(([valor, rotulo]) => {
      const marcado = d.pneus === valor;
      page.drawRectangle({ x: xPneu, y: yBarra - 1, width: 10, height: 10, borderColor: CORES.navy900, borderWidth: 0.9, color: marcado ? CORES.navy900 : CORES.branco });
      if (marcado) texto(page, 'X', { x: xPneu + 2.4, y: yBarra + 1, size: 8, font: negrito, color: CORES.branco });
      texto(page, rotulo, { x: xPneu + 15, y: yBarra, size: 10, font: marcado ? negrito : fonte, color: CORES.textDark });
      xPneu += 76;
    });
    y -= 30;

    secao('Dados da ocorrência');
    d.ocorrencia.forEach(linhaCampos);

    secao('Objetos e pertences');
    quebrarTexto(fonte, textoSeguro(d.pertences || 'Nenhum declarado.'), 10, larguraConteudo).slice(0, 5).forEach(l => {
      page.drawText(l, { x: margem, y, size: 10, font: fonte, color: CORES.textDark });
      y -= 13;
    });
    y -= 10;

    quebrarTexto(italico, textoSeguro(d.declaracao), 9, larguraConteudo).forEach(l => {
      page.drawText(l, { x: margem, y, size: 9, font: italico, color: CORES.textDark });
      y -= 12;
    });

    // ---------- Assinaturas (linha + nome + função, como no formulário de papel) ----------
    const assC = d.assCondutor || {};
    const assM = d.assMotorista || {};
    const imgCondutor = assC.bytes ? await embutirImagem(pdfDoc, assC.bytes, 'image/png') : null;
    const imgMotorista = assM.bytes ? await embutirImagem(pdfDoc, assM.bytes, 'image/png') : null;
    const larguraAss = (larguraConteudo - 40) / 2;
    const yLinha = Math.max(y - 76, 110); // logo abaixo da declaração

    function blocoAssinatura(x, imagem, nome, funcao, extras, aviso) {
      if (imagem) desenharImagemContida(page, imagem, x + 10, yLinha + 4, larguraAss - 20, 60);
      if (aviso) {
        quebrarTexto(negrito, textoSeguro(aviso), 9, larguraAss).slice(0, 3).forEach((l, i, arr) => {
          page.drawText(l, { x, y: yLinha + 8 + (arr.length - 1 - i) * 11, size: 9, font: negrito, color: LARANJA });
        });
      }
      page.drawRectangle({ x, y: yLinha, width: larguraAss, height: 0.8, color: CORES.textDark });
      page.drawText(truncar(negrito, textoSeguro(nome || ' '), 9.5, larguraAss), { x, y: yLinha - 13, size: 9.5, font: negrito, color: CORES.textDark });
      texto(page, funcao, { x, y: yLinha - 24, size: 8, font: fonte, color: CORES.textMuted });
      (extras || []).forEach((l, i) => {
        page.drawText(truncar(fonte, textoSeguro(l), 7, larguraAss), { x, y: yLinha - 35 - i * 9, size: 7, font: fonte, color: CORES.textMuted });
      });
    }

    let extrasCondutor = [];
    let avisoCondutor = null;
    if (d.status === 'assinado') {
      extrasCondutor = [
        assC.quando ? `Assinado eletronicamente em ${assC.quando}` : '',
        assC.local ? `Coordenadas: ${assC.local}` : '',
      ].filter(Boolean);
    } else if (d.status === 'sem_assinatura') {
      avisoCondutor = `Não assinado: ${assC.motivo || 'motivo não informado'}`;
      extrasCondutor = [
        assC.observacao ? `Obs.: ${assC.observacao}` : '',
        assC.quando ? `Registrado em ${assC.quando}` : '',
      ].filter(Boolean);
    }
    blocoAssinatura(margem, imgCondutor, assC.nome, 'Condutor do veículo', extrasCondutor, avisoCondutor);
    blocoAssinatura(margem + larguraAss + 40, imgMotorista, assM.nome, 'Motorista do reboque', [], null);

    // ---------- Página 2: registro fotográfico ----------
    page = novaPagina();
    y = cabecalho(page) - 30;
    centralizado(page, 'REGISTRO FOTOGRÁFICO', y, 13, negrito, CORES.navy900);
    y -= 22;

    const gap = 14;
    const wFoto = (larguraConteudo - gap) / 2;
    const hFoto = 180;
    for (let i = 0; i < d.fotos.length; i++) {
      const f = d.fotos[i];
      const x = margem + (i % 2) * (wFoto + gap);
      const yBase = y - Math.floor(i / 2) * (hFoto + 28) - hFoto;
      page.drawRectangle({ x, y: yBase, width: wFoto, height: hFoto, color: CORES.bgLight });
      const img = await embutirImagem(pdfDoc, f.bytes, f.tipo);
      if (img) desenharImagemContida(page, img, x, yBase, wFoto, hFoto);
      else texto(page, 'Foto indisponível', { x: x + 10, y: yBase + hFoto / 2, size: 10, font: fonte, color: CORES.textMuted });
      texto(page, f.rotulo.toUpperCase(), { x, y: yBase - 12, size: 7.5, font: negrito, color: CORES.textMuted });
    }

    // Rodapé: código de verificação (quando houver) e paginação
    paginas.forEach((p, i) => {
      p.drawRectangle({ x: margem, y: 34, width: larguraConteudo, height: 0.6, color: LINHA });
      if (d.hash) texto(p, `Código de verificação: ${d.hash}`, { x: margem, y: 22, size: 6.5, font: fonte, color: CORES.textMuted });
      const pag = `Página ${i + 1} de ${paginas.length}`;
      texto(p, pag, { x: largura - margem - fonte.widthOfTextAtSize(textoSeguro(pag), 7), y: 22, size: 7, font: fonte, color: CORES.textMuted });
    });

    return pdfDoc.save();
  }

  const PdfExport = { gerarBytesServico, gerarBytesRelatorio, gerarBytesLaudo };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PdfExport;
  } else {
    window.PdfExport = PdfExport;
  }
})();
