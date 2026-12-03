// Editor de foto do checklist: depois de tirar a foto, mostra em tela cheia e permite
// rabiscar por cima com o dedo (cor e espessura selecionáveis) antes de salvar.
// Uso: EditorFoto.abrir(blob, { titulo, aoSalvar(blobFinal), aoRefazer() })
//  - "Salvar sem desenho" devolve a foto original (sem nenhum traço)
//  - "Salvar com desenho" devolve a foto com os traços gravados nela (JPEG)
(() => {
  'use strict';

  const QUALIDADE = 0.85;
  // Espessura proporcional ao tamanho da foto, para o traço parecer igual em qualquer resolução
  const ESPESSURAS = [
    { rotulo: 'Traço fino', fator: 0.006 },
    { rotulo: 'Traço médio', fator: 0.011 },
    { rotulo: 'Traço grosso', fator: 0.02 },
  ];

  const raiz = document.getElementById('ckEditorFoto');
  const titulo = document.getElementById('ckEditorTitulo');
  const area = document.getElementById('ckEditorArea');
  const canvas = document.getElementById('ckEditorCanvas');
  const ctx = canvas.getContext('2d');
  const coresEl = document.getElementById('ckEditorCores');
  const btnEspessura = document.getElementById('ckEditorEspessura');
  const btnDesfazer = document.getElementById('ckEditorDesfazer');
  const btnLimpar = document.getElementById('ckEditorLimpar');
  const btnSemDesenho = document.getElementById('ckEditorSemDesenho');
  const btnComDesenho = document.getElementById('ckEditorComDesenho');
  const btnFechar = document.getElementById('ckEditorFechar');
  const btnRefazer = document.getElementById('ckEditorRefazer');

  let blobOriginal = null;
  let imagem = null;          // foto carregada (desenhada como fundo do canvas)
  let urlImagem = null;
  let tracos = [];            // { cor, largura, pontos: [{x, y}] } em pixels da foto
  let tracoAtual = null;
  let cor = '#e0242b';
  let indiceEspessura = 0;
  let opcoes = {};
  let salvando = false;

  function larguraTraco() {
    return Math.max(2, Math.max(canvas.width, canvas.height) * ESPESSURAS[indiceEspessura].fator);
  }

  function desenharTraco(t) {
    ctx.strokeStyle = t.cor;
    ctx.fillStyle = t.cor;
    ctx.lineWidth = t.largura;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const p = t.pontos;
    if (p.length === 1) {
      ctx.beginPath();
      ctx.arc(p[0].x, p[0].y, t.largura / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    // Curvas suaves passando pelos pontos médios (evita traço "quebrado")
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i].x + p[i + 1].x) / 2;
      const my = (p[i].y + p[i + 1].y) / 2;
      ctx.quadraticCurveTo(p[i].x, p[i].y, mx, my);
    }
    ctx.lineTo(p[p.length - 1].x, p[p.length - 1].y);
    ctx.stroke();
  }

  function redesenhar() {
    if (!imagem) return;
    ctx.drawImage(imagem, 0, 0, canvas.width, canvas.height);
    tracos.forEach(desenharTraco);
    if (tracoAtual) desenharTraco(tracoAtual);
  }

  function atualizarBotoes() {
    const temDesenho = tracos.length > 0;
    btnDesfazer.disabled = !temDesenho;
    btnLimpar.disabled = !temDesenho;
    btnComDesenho.disabled = !temDesenho;
  }

  // Ajusta o tamanho exibido do canvas para caber na área, mantendo a proporção da foto
  function ajustarTamanho() {
    if (!imagem) return;
    const ret = area.getBoundingClientRect();
    if (!ret.width || !ret.height) return;
    const escala = Math.min(ret.width / canvas.width, ret.height / canvas.height);
    canvas.style.width = `${Math.floor(canvas.width * escala)}px`;
    canvas.style.height = `${Math.floor(canvas.height * escala)}px`;
  }

  function pontoDoEvento(ev) {
    const ret = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - ret.left) * (canvas.width / ret.width),
      y: (ev.clientY - ret.top) * (canvas.height / ret.height),
    };
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (!imagem || tracoAtual) return;
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* já liberado */ }
    tracoAtual = { cor, largura: larguraTraco(), pontos: [pontoDoEvento(ev)], pointerId: ev.pointerId };
    redesenhar();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!tracoAtual || ev.pointerId !== tracoAtual.pointerId) return;
    ev.preventDefault();
    const eventos = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    (eventos.length ? eventos : [ev]).forEach(e => tracoAtual.pontos.push(pontoDoEvento(e)));
    redesenhar();
  });
  const finalizarTraco = (ev) => {
    if (!tracoAtual || ev.pointerId !== tracoAtual.pointerId) return;
    delete tracoAtual.pointerId;
    tracos.push(tracoAtual);
    tracoAtual = null;
    redesenhar();
    atualizarBotoes();
  };
  canvas.addEventListener('pointerup', finalizarTraco);
  canvas.addEventListener('pointercancel', finalizarTraco);

  coresEl.addEventListener('click', (ev) => {
    const botao = ev.target.closest('button[data-cor]');
    if (!botao) return;
    cor = botao.dataset.cor;
    coresEl.querySelectorAll('button').forEach(b => {
      b.classList.toggle('ativo', b === botao);
      b.setAttribute('aria-checked', b === botao ? 'true' : 'false');
    });
  });

  btnEspessura.addEventListener('click', () => {
    indiceEspessura = (indiceEspessura + 1) % ESPESSURAS.length;
    btnEspessura.textContent = ESPESSURAS[indiceEspessura].rotulo;
  });

  btnDesfazer.addEventListener('click', () => {
    tracos.pop();
    redesenhar();
    atualizarBotoes();
  });

  btnLimpar.addEventListener('click', () => {
    tracos = [];
    redesenhar();
    atualizarBotoes();
  });

  function fechar() {
    raiz.hidden = true;
    document.body.classList.remove('ck-editor-aberto');
    window.removeEventListener('resize', ajustarTamanho);
    if (urlImagem) URL.revokeObjectURL(urlImagem);
    urlImagem = null;
    imagem = null;
    blobOriginal = null;
    tracos = [];
    tracoAtual = null;
    // Libera a memória do canvas (fotos grandes ocupam bastante no celular)
    canvas.width = 1;
    canvas.height = 1;
  }

  function concluir(blob) {
    const aoSalvar = opcoes.aoSalvar;
    fechar();
    if (aoSalvar) aoSalvar(blob);
  }

  btnSemDesenho.addEventListener('click', () => {
    if (salvando || !blobOriginal) return;
    concluir(blobOriginal);
  });

  btnComDesenho.addEventListener('click', () => {
    if (salvando || !imagem) return;
    if (!tracos.length) { concluir(blobOriginal); return; }
    salvando = true;
    btnComDesenho.disabled = true;
    redesenhar();
    canvas.toBlob(blob => {
      salvando = false;
      concluir(blob || blobOriginal);
    }, 'image/jpeg', QUALIDADE);
  });

  btnFechar.addEventListener('click', fechar);

  btnRefazer.addEventListener('click', () => {
    const aoRefazer = opcoes.aoRefazer;
    fechar();
    if (aoRefazer) aoRefazer();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !raiz.hidden) fechar();
  });

  function abrir(blob, novasOpcoes = {}) {
    opcoes = novasOpcoes;
    blobOriginal = blob;
    tracos = [];
    tracoAtual = null;
    salvando = false;
    titulo.textContent = opcoes.titulo || 'Foto';
    atualizarBotoes();

    if (urlImagem) URL.revokeObjectURL(urlImagem);
    urlImagem = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      if (blobOriginal !== blob) return; // outra foto foi aberta enquanto carregava
      imagem = img;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      raiz.hidden = false;
      document.body.classList.add('ck-editor-aberto');
      window.addEventListener('resize', ajustarTamanho);
      requestAnimationFrame(() => { ajustarTamanho(); redesenhar(); });
    };
    img.onerror = () => {
      fechar();
      if (window.GuinchoApp) window.GuinchoApp.mostrarToast('Não foi possível abrir a foto.');
    };
    img.src = urlImagem;
  }

  window.EditorFoto = { abrir };
})();
