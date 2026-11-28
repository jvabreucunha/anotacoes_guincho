// Quadro de assinatura com o dedo (ou mouse) sobre um <canvas>.
// Uso: const pad = CriarPadAssinatura(canvas, { aoMudar });
//      pad.vazio()          -> true se nada foi desenhado
//      pad.limpar()
//      pad.paraPng()        -> Promise<Blob> (PNG com fundo transparente, recortado no traço)
//      pad.paraDataUrl()    -> string data:image/png (recortado no traço)
//      pad.redimensionar()  -> chamar quando o canvas passa a ficar visível
(() => {
  'use strict';

  function CriarPadAssinatura(canvas, opcoes = {}) {
    const ctx = canvas.getContext('2d');
    let tracos = [];      // lista de traços; cada traço é uma lista de pontos {x, y} em px CSS
    let tracoAtual = null;

    function configurarContexto() {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0a1830';
      ctx.lineWidth = 2.6;
    }

    function redimensionar() {
      const ret = canvas.getBoundingClientRect();
      if (!ret.width || !ret.height) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(ret.width * dpr);
      canvas.height = Math.round(ret.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      configurarContexto();
      redesenhar();
    }

    function desenharTraco(pontos) {
      if (!pontos.length) return;
      ctx.beginPath();
      ctx.moveTo(pontos[0].x, pontos[0].y);
      if (pontos.length === 1) {
        ctx.lineTo(pontos[0].x + 0.1, pontos[0].y + 0.1); // um toque vira um ponto
      } else {
        // Curvas suaves passando pelo meio de cada par de pontos
        for (let i = 1; i < pontos.length - 1; i++) {
          const meioX = (pontos[i].x + pontos[i + 1].x) / 2;
          const meioY = (pontos[i].y + pontos[i + 1].y) / 2;
          ctx.quadraticCurveTo(pontos[i].x, pontos[i].y, meioX, meioY);
        }
        const ultimo = pontos[pontos.length - 1];
        ctx.lineTo(ultimo.x, ultimo.y);
      }
      ctx.stroke();
    }

    function redesenhar() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      tracos.forEach(desenharTraco);
    }

    function pontoDoEvento(ev) {
      const ret = canvas.getBoundingClientRect();
      return { x: ev.clientX - ret.left, y: ev.clientY - ret.top };
    }

    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (canvas.width === 0) redimensionar();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ponteiro já liberado */ }
      tracoAtual = [pontoDoEvento(ev)];
      tracos.push(tracoAtual);
      redesenhar();
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!tracoAtual) return;
      ev.preventDefault();
      tracoAtual.push(pontoDoEvento(ev));
      redesenhar();
    });
    const finalizar = () => {
      if (!tracoAtual) return;
      tracoAtual = null;
      if (opcoes.aoMudar) opcoes.aoMudar();
    };
    canvas.addEventListener('pointerup', finalizar);
    canvas.addEventListener('pointercancel', finalizar);
    canvas.addEventListener('pointerleave', finalizar);

    // Gera uma imagem só da área com traço (sem as bordas vazias), em resolução fixa
    function canvasRecortado() {
      const todos = tracos.flat();
      if (!todos.length) return null;
      const margem = 6;
      const minX = Math.max(0, Math.min(...todos.map(p => p.x)) - margem);
      const minY = Math.max(0, Math.min(...todos.map(p => p.y)) - margem);
      const maxX = Math.max(...todos.map(p => p.x)) + margem;
      const maxY = Math.max(...todos.map(p => p.y)) + margem;
      const escala = 2;
      const saida = document.createElement('canvas');
      saida.width = Math.max(1, Math.round((maxX - minX) * escala));
      saida.height = Math.max(1, Math.round((maxY - minY) * escala));
      const c = saida.getContext('2d');
      c.setTransform(escala, 0, 0, escala, -minX * escala, -minY * escala);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = '#0a1830';
      c.lineWidth = 2.6;
      tracos.forEach(pontos => {
        if (!pontos.length) return;
        c.beginPath();
        c.moveTo(pontos[0].x, pontos[0].y);
        if (pontos.length === 1) c.lineTo(pontos[0].x + 0.1, pontos[0].y + 0.1);
        for (let i = 1; i < pontos.length - 1; i++) {
          c.quadraticCurveTo(pontos[i].x, pontos[i].y, (pontos[i].x + pontos[i + 1].x) / 2, (pontos[i].y + pontos[i + 1].y) / 2);
        }
        if (pontos.length > 1) c.lineTo(pontos[pontos.length - 1].x, pontos[pontos.length - 1].y);
        c.stroke();
      });
      return saida;
    }

    configurarContexto();
    window.addEventListener('resize', () => { if (canvas.offsetParent) redimensionar(); });

    return {
      vazio: () => tracos.every(t => t.length === 0),
      limpar() {
        tracos = [];
        tracoAtual = null;
        redesenhar();
        if (opcoes.aoMudar) opcoes.aoMudar();
      },
      redimensionar,
      paraPng() {
        const c = canvasRecortado();
        if (!c) return Promise.resolve(null);
        return new Promise(resolve => c.toBlob(resolve, 'image/png'));
      },
      paraDataUrl() {
        const c = canvasRecortado();
        return c ? c.toDataURL('image/png') : null;
      },
    };
  }

  window.CriarPadAssinatura = CriarPadAssinatura;
})();
