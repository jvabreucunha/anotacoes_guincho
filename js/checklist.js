// Checklist de recebimento do veículo (Laudo Preliminar de Assistência).
//
// Armazenamento:
//  - Dados do checklist: localStorage ('guincho_checklists_v1'), igual aos serviços.
//  - Fotos: IndexedDB ('guincho_fotos'), no próprio celular. O checklist guarda apenas
//    o id de cada foto (o "endereço" dela no IndexedDB). O localStorage tem limite de
//    ~5 MB, por isso as fotos não podem ficar junto com os dados.
(() => {
  'use strict';

  const STORAGE_KEY_CHECKLISTS = 'guincho_checklists_v1';
  const STORAGE_KEY_SEQ = 'guincho_checklist_seq_v1';
  const STORAGE_KEY_MOTORISTA = 'guincho_motorista_v1';
  const DB_NOME = 'guincho_fotos';
  const DB_VERSAO = 1;
  const DB_STORE = 'fotos';

  // Fotos são reduzidas antes de salvar: uma foto de celular tem 3–6 MB; assim fica ~200–400 KB.
  const FOTO_LADO_MAX = 1600;
  const FOTO_QUALIDADE = 0.8;

  const POSICOES_FOTO = [
    { chave: 'frontal', rotulo: 'Frente' },
    { chave: 'traseira', rotulo: 'Traseira' },
    { chave: 'lateralDireita', rotulo: 'Lateral direita' },
    { chave: 'lateralEsquerda', rotulo: 'Lateral esquerda' },
    { chave: 'interna', rotulo: 'Interna' },
  ];

  const ROTULO_PNEUS = { novos: 'Novos', bons: 'Bons', ruins: 'Ruins' };

  // Dados da empresa impressos no cabeçalho do laudo (os mesmos do formulário de papel)
  const EMPRESA = {
    nome: 'J. Batista Guincho',
    endereco: 'Rua Manoel Jordão Simas, nº 460 - Sertão do Trombudo',
    cidade: 'Itapema/SC - CEP 88220-000',
    telefone: '(47) 99983-2710',
  };

  const DECLARACAO = 'Declaro estar de acordo com as informações contidas neste laudo, inclusive quanto ao estado do veículo registrado nas fotos.';

  // ---------- Utilitários ----------

  function toast(msg) {
    if (window.GuinchoApp) window.GuinchoApp.mostrarToast(msg);
  }

  function gerarId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function doisDigitos(n) { return String(n).padStart(2, '0'); }

  function hojeInput() {
    const d = new Date();
    return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
  }

  function agoraHoraInput() {
    const d = new Date();
    return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
  }

  function formatarDataBr(dataInput) {
    if (!dataInput) return '';
    const [a, m, d] = dataInput.split('-');
    return `${d}/${m}/${a}`;
  }

  function formatarCpf(valor) {
    const d = (valor || '').replace(/\D/g, '').slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }

  function cpfValido(valor) {
    const d = (valor || '').replace(/\D/g, '');
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    const digito = (base) => {
      let soma = 0;
      for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i);
      const resto = (soma * 10) % 11;
      return resto === 10 ? 0 : resto;
    };
    return digito(d.slice(0, 9)) === Number(d[9]) && digito(d.slice(0, 10)) === Number(d[10]);
  }

  // Placa antiga (ABC1234) ou Mercosul (ABC1D23)
  function placaValida(placa) {
    return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test((placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase());
  }

  function normalizarPlaca(placa) {
    return (placa || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  }

  // ---------- Persistência dos checklists (localStorage) ----------

  function getChecklists() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CHECKLISTS);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      console.error('Erro ao ler checklists', e);
      return [];
    }
  }

  function setChecklists(lista) {
    localStorage.setItem(STORAGE_KEY_CHECKLISTS, JSON.stringify(lista));
  }

  // ---------- Persistência das fotos (IndexedDB) ----------

  let dbPromise = null;
  function abrirDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('Este navegador não suporta armazenamento de fotos.')); return; }
      const req = indexedDB.open(DB_NOME, DB_VERSAO);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }

  function operacaoDb(modo, executar) {
    return abrirDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, modo);
      const store = tx.objectStore(DB_STORE);
      let resultado;
      const req = executar(store);
      if (req) req.onsuccess = () => { resultado = req.result; };
      tx.oncomplete = () => resolve(resultado);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Operação cancelada'));
    }));
  }

  const salvarFoto = (id, blob) => operacaoDb('readwrite', store => store.put(blob, id));
  const lerFoto = (id) => operacaoDb('readonly', store => store.get(id));
  const excluirFotos = (ids) => operacaoDb('readwrite', store => { ids.forEach(id => store.delete(id)); });

  // Pede ao navegador para não apagar os dados do app quando o celular estiver com pouco espaço.
  function pedirArmazenamentoPersistente() {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persisted().then(jaPersistente => {
        if (!jaPersistente) navigator.storage.persist().catch(() => {});
      }).catch(() => {});
    }
  }

  function comprimirFoto(arquivo) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const escala = Math.min(1, FOTO_LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * escala);
        canvas.height = Math.round(img.naturalHeight * escala);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => {
          if (blob) resolve(blob);
          else resolve(arquivo); // se o navegador não conseguir comprimir, guarda a original
        }, 'image/jpeg', FOTO_QUALIDADE);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')); };
      img.src = url;
    });
  }

  // ---------- Elementos ----------

  const areaLista = document.getElementById('checklistListaArea');
  const listaEl = document.getElementById('listaChecklists');
  const vazioEl = document.getElementById('checklistsVazio');
  const btnNovo = document.getElementById('btnNovoChecklist');

  const form = document.getElementById('form-checklist');
  const inputEditingId = document.getElementById('ckEditingId');
  const inputNome = document.getElementById('ckNome');
  const inputCpf = document.getElementById('ckCpf');
  const linhaRelacaoOutros = document.getElementById('ckLinhaRelacaoOutros');
  const inputRelacaoOutros = document.getElementById('ckRelacaoOutros');
  const inputPlaca = document.getElementById('ckPlaca');
  const inputMarca = document.getElementById('ckMarca');
  const inputModelo = document.getElementById('ckModelo');
  const inputCor = document.getElementById('ckCor');
  const inputAno = document.getElementById('ckAno');
  const inputCombustivel = document.getElementById('ckCombustivel');
  const medidorSvg = document.getElementById('ckMedidor');
  const ponteiro = document.getElementById('ckPonteiro');
  const medidorValor = document.getElementById('ckMedidorValor');
  const medidorNivel = document.getElementById('ckMedidorNivel');
  const inputData = document.getElementById('ckData');
  const inputHora = document.getElementById('ckHora');
  const selectServico = document.getElementById('ckServicoSelect');
  const linhaServicoOutro = document.getElementById('ckLinhaServicoOutro');
  const inputServicoOutro = document.getElementById('ckServicoOutro');
  const inputProprietario = document.getElementById('ckProprietario');
  const btnLocalizacao = document.getElementById('ckBtnLocalizacao');
  const localStatus = document.getElementById('ckLocalStatus');
  const inputRua = document.getElementById('ckRua');
  const inputCidade = document.getElementById('ckCidade');
  const inputNumero = document.getElementById('ckNumero');
  const inputBairro = document.getElementById('ckBairro');
  const inputPertences = document.getElementById('ckPertences');
  const fotosEl = document.getElementById('ckFotos');
  const btnSalvar = document.getElementById('ckBtnSalvar');
  const btnCancelar = document.getElementById('ckBtnCancelar');

  const radiosValor = (nome) => {
    const marcado = form.querySelector(`input[name="${nome}"]:checked`);
    return marcado ? marcado.value : '';
  };
  const marcarRadio = (nome, valor) => {
    form.querySelectorAll(`input[name="${nome}"]`).forEach(r => { r.checked = r.value === String(valor); });
  };

  // ---------- Estado das fotos do formulário ----------
  // Para cada posição: { id } = foto já salva no IndexedDB; { blob } = foto nova, ainda não salva.
  // Fotos novas só vão para o IndexedDB ao salvar o checklist (evita fotos órfãs se cancelar).
  let fotosForm = {};
  let urlsPreviewForm = [];

  function liberarUrls(lista) {
    lista.forEach(u => URL.revokeObjectURL(u));
    lista.length = 0;
  }

  function renderFotosForm() {
    liberarUrls(urlsPreviewForm);
    fotosEl.innerHTML = POSICOES_FOTO.map(p => `
      <label class="ck-foto" data-chave="${p.chave}">
        <input type="file" accept="image/*" capture="environment" data-chave="${p.chave}">
        <svg class="icon"><use href="#icon-camera"></use></svg>
        <span class="ck-foto-rotulo">${p.rotulo}</span>
      </label>
    `).join('');

    fotosEl.querySelectorAll('.ck-foto').forEach(tile => {
      atualizarTileFoto(tile);
      tile.querySelector('input').addEventListener('change', aoEscolherFoto);
    });
  }

  function definirImagemTile(tile, blob) {
    let img = tile.querySelector('img');
    if (!img) {
      img = document.createElement('img');
      img.alt = '';
      tile.insertBefore(img, tile.firstChild);
    }
    const url = URL.createObjectURL(blob);
    urlsPreviewForm.push(url);
    img.src = url;
    tile.classList.add('tem-foto');
  }

  function atualizarTileFoto(tile) {
    const estado = fotosForm[tile.dataset.chave];
    if (!estado) return;
    if (estado.blob) { definirImagemTile(tile, estado.blob); return; }
    if (estado.id) {
      tile.classList.add('tem-foto');
      lerFoto(estado.id).then(blob => {
        // Só aplica se o tile ainda está na tela e com a mesma foto
        if (blob && fotosForm[tile.dataset.chave] === estado && tile.isConnected) definirImagemTile(tile, blob);
      }).catch(e => console.error('Erro ao carregar foto', e));
    }
  }

  async function aoEscolherFoto(ev) {
    const input = ev.target;
    const arquivo = input.files && input.files[0];
    input.value = '';
    if (!arquivo) return;
    const chave = input.dataset.chave;
    const tile = input.closest('.ck-foto');
    let blob;
    try {
      blob = await comprimirFoto(arquivo);
    } catch (e) {
      console.error(e);
      toast('Não foi possível usar essa foto.');
      return;
    }
    const rotulo = (POSICOES_FOTO.find(p => p.chave === chave) || {}).rotulo || 'Foto';
    window.EditorFoto.abrir(blob, {
      titulo: rotulo,
      aoSalvar: (final) => aplicarFoto(chave, tile, final),
      aoRefazer: () => input.click(),
    });
  }

  function aplicarFoto(chave, tile, blob) {
    const anterior = fotosForm[chave] || {};
    fotosForm[chave] = { blob, idAnterior: anterior.id || anterior.idAnterior };
    if (tile.isConnected) definirImagemTile(tile, blob);
    if (POSICOES_FOTO.every(p => fotoPreenchida(p.chave))) fotosEl.classList.remove('ck-erro');
  }

  function fotoPreenchida(chave) {
    const f = fotosForm[chave];
    return !!(f && (f.id || f.blob));
  }


  // ---------- Medidor de combustível ----------
  // Valor em porcentagem (0 a 100, de 5 em 5). Começa sempre no meio (50%).
  // O ponteiro gira em torno de (100,105) no SVG: -90° = 0% (R), 0° = 50%, +90° = 100% (C).
  const COMBUSTIVEL_PADRAO = 50;
  const COMBUSTIVEL_PASSO = 5;

  function definirCombustivel(valor) {
    let pct = Math.round(Number(valor) / COMBUSTIVEL_PASSO) * COMBUSTIVEL_PASSO;
    if (!Number.isFinite(pct)) pct = COMBUSTIVEL_PADRAO;
    pct = Math.max(0, Math.min(100, pct));
    inputCombustivel.value = String(pct);
    ponteiro.style.transform = `rotate(${(pct / 100) * 180 - 90}deg)`;
    medidorNivel.style.strokeDasharray = `${pct} 100`;
    const reserva = pct <= 10;
    medidorNivel.classList.toggle('reserva', reserva);
    medidorValor.textContent = `${pct}%`;
    medidorValor.classList.toggle('reserva', reserva);
    medidorSvg.setAttribute('aria-valuenow', String(pct));
    medidorSvg.setAttribute('aria-valuetext', `${pct}%`);
  }

  // Converte a posição do dedo/mouse (em coordenadas do SVG) na porcentagem do medidor
  function combustivelPelaPosicao(ev) {
    const ctm = medidorSvg.getScreenCTM();
    if (!ctm) return Number(inputCombustivel.value);
    const ponto = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    let angulo = Math.atan2(105 - ponto.y, ponto.x - 100) * 180 / Math.PI; // 180 = esquerda, 0 = direita
    if (angulo < -90) angulo = 180; // abaixo do eixo, lado esquerdo
    else if (angulo < 0) angulo = 0; // abaixo do eixo, lado direito
    return ((180 - angulo) / 180) * 100;
  }

  let arrastandoPonteiro = false;
  medidorSvg.addEventListener('pointerdown', (ev) => {
    arrastandoPonteiro = true;
    try { medidorSvg.setPointerCapture(ev.pointerId); } catch (e) { /* ponteiro já liberado */ }
    medidorSvg.classList.add('arrastando');
    definirCombustivel(combustivelPelaPosicao(ev));
  });
  medidorSvg.addEventListener('pointermove', (ev) => {
    if (arrastandoPonteiro) definirCombustivel(combustivelPelaPosicao(ev));
  });
  const soltarPonteiro = () => { arrastandoPonteiro = false; medidorSvg.classList.remove('arrastando'); };
  medidorSvg.addEventListener('pointerup', soltarPonteiro);
  medidorSvg.addEventListener('pointercancel', soltarPonteiro);
  medidorSvg.addEventListener('keydown', (ev) => {
    const atual = Number(inputCombustivel.value);
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') { ev.preventDefault(); definirCombustivel(atual - COMBUSTIVEL_PASSO); }
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') { ev.preventDefault(); definirCombustivel(atual + COMBUSTIVEL_PASSO); }
  });

  // Checklists antigos guardavam o combustível de 0 a 4 (R, 1/4, 1/2, 3/4, C)
  function combustivelPercentual(veiculo) {
    if (veiculo.combustivelPct != null) return Number(veiculo.combustivelPct);
    if (veiculo.combustivel != null) return Number(veiculo.combustivel) * 25;
    return null;
  }

  // ---------- Serviço (lista de opções + "Outro") ----------

  function atualizarServicoOutro() {
    linhaServicoOutro.hidden = selectServico.value !== '__outro__';
  }

  function valorServico() {
    if (selectServico.value === '__outro__') return inputServicoOutro.value.trim();
    return selectServico.value;
  }

  // Ao abrir um checklist salvo: se o serviço está na lista, seleciona; senão vai para "Outro"
  function definirServico(texto) {
    const opcao = [...selectServico.options].find(o => o.value && o.value !== '__outro__' && o.value === texto);
    if (opcao || !texto) {
      selectServico.value = texto;
      inputServicoOutro.value = '';
    } else {
      selectServico.value = '__outro__';
      inputServicoOutro.value = texto;
    }
    atualizarServicoOutro();
  }

  // ---------- Localização atual (GPS → rua e cidade) ----------
  // Usa o Geocoder do Google Maps (já carregado pelo app) e, se ele não estiver disponível
  // ou a chave não permitir, cai para o Nominatim (OpenStreetMap), que é gratuito.

  // O número não é preenchido pelo GPS (costuma vir errado): o usuário digita no campo Número.
  function montarEnderecoGoogle(resultados) {
    // Procura cada informação no resultado mais preciso que a tiver (o 1º às vezes não tem a rua)
    const pegar = (...tipos) => {
      for (const r of resultados) {
        for (const tipo of tipos) {
          const c = (r.address_components || []).find(comp => comp.types.includes(tipo));
          if (c) return c.long_name;
        }
      }
      return '';
    };
    return {
      rua: pegar('route'),
      bairro: pegar('sublocality_level_1', 'sublocality', 'neighborhood'),
      cidade: pegar('administrative_area_level_2', 'locality'),
    };
  }

  function geocodificarGoogle(lat, lng) {
    return new Promise((resolve, reject) => {
      if (!(window.google && google.maps && google.maps.Geocoder)) { reject(new Error('Google indisponível')); return; }
      new google.maps.Geocoder().geocode({ location: { lat, lng }, language: 'pt-BR' }, (resultados, status) => {
        if (status === 'OK' && resultados && resultados.length) {
          const endereco = montarEnderecoGoogle(resultados);
          if (endereco.rua || endereco.cidade) { resolve(endereco); return; }
        }
        reject(new Error(`Geocoder: ${status}`));
      });
    });
  }

  async function geocodificarNominatim(lat, lng) {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=pt-BR&zoom=18`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error(`Nominatim: ${resp.status}`);
    const dados = await resp.json();
    const a = dados.address || {};
    return {
      rua: a.road || a.pedestrian || a.footway || '',
      bairro: a.suburb || a.neighbourhood || a.quarter || '',
      cidade: a.city || a.town || a.village || a.municipality || '',
    };
  }

  function obterPosicao() {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) { reject(new Error('sem-gps')); return; }
      navigator.geolocation.getCurrentPosition(
        pos => resolve(pos.coords),
        erro => reject(erro),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
      );
    });
  }

  let buscandoLocal = false;
  // manual = true quando o usuário tocou no botão: sobrescreve os campos e avisa erros.
  // manual = false (ao abrir um checklist novo): só preenche campos vazios e falha em silêncio.
  async function preencherLocalAtual({ manual }) {
    if (buscandoLocal) return;
    if (!manual && navigator.permissions && navigator.permissions.query) {
      // Se o usuário já negou a localização, não fica pedindo de novo a cada checklist
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm.state === 'denied') return;
      } catch (e) { /* navegador sem suporte à consulta: segue e tenta */ }
    }
    buscandoLocal = true;
    btnLocalizacao.classList.add('carregando');
    localStatus.textContent = 'buscando localização...';
    try {
      const coords = await obterPosicao();
      let endereco;
      try {
        endereco = await geocodificarGoogle(coords.latitude, coords.longitude);
      } catch (e) {
        endereco = await geocodificarNominatim(coords.latitude, coords.longitude);
      }
      if (form.hidden) return; // usuário saiu do formulário enquanto buscava
      if (endereco.rua && (manual || !inputRua.value.trim())) inputRua.value = endereco.rua;
      if (endereco.bairro && (manual || !inputBairro.value.trim())) inputBairro.value = endereco.bairro;
      if (endereco.cidade && (manual || !inputCidade.value.trim())) inputCidade.value = endereco.cidade;
      localStatus.textContent = '· pela sua localização';
    } catch (e) {
      console.warn('Não foi possível obter o local atual', e);
      localStatus.textContent = '';
      if (manual) {
        const negado = e && e.code === 1;
        toast(negado ? 'Permita o acesso à localização para preencher o local.' : 'Não foi possível obter sua localização.');
      }
    } finally {
      buscandoLocal = false;
      btnLocalizacao.classList.remove('carregando');
    }
  }

  function atualizarRelacao() {
    linhaRelacaoOutros.hidden = inputProprietario.checked;
  }

  function limparErros() {
    form.querySelectorAll('.ck-erro').forEach(el => el.classList.remove('ck-erro'));
  }

  function limparFormulario() {
    form.reset();
    inputEditingId.value = '';
    inputProprietario.checked = true;
    inputData.value = hojeInput();
    inputHora.value = agoraHoraInput();
    fotosForm = {};
    limparErros();
    atualizarRelacao();
    definirCombustivel(COMBUSTIVEL_PADRAO);
    renderFotosForm();
    atualizarServicoOutro();
    localStatus.textContent = '';
    btnSalvar.textContent = 'Salvar e ir para assinatura';
  }

  function mostrarLista() {
    form.hidden = true;
    areaDetalhe.hidden = true;
    areaLista.hidden = false;
    window.scrollTo(0, 0);
    liberarUrls(urlsPreviewForm);
    renderLista();
  }

  function mostrarFormulario() {
    areaLista.hidden = true;
    areaDetalhe.hidden = true;
    form.hidden = false;
    window.scrollTo(0, 0);
  }

  function novoChecklist() {
    limparFormulario();
    mostrarFormulario();
    preencherLocalAtual({ manual: false });
  }

  function carregarParaEdicao(id) {
    const c = getChecklists().find(x => x.id === id);
    if (!c) return;
    limparFormulario();
    inputEditingId.value = c.id;
    inputNome.value = c.condutor.nome || '';
    inputCpf.value = formatarCpf(c.condutor.cpf || '');
    inputProprietario.checked = (c.condutor.relacao || 'proprietario') === 'proprietario';
    inputRelacaoOutros.value = c.condutor.relacaoOutros || '';
    inputPlaca.value = c.veiculo.placa || '';
    inputMarca.value = c.veiculo.marca || '';
    inputModelo.value = c.veiculo.modelo || '';
    inputCor.value = c.veiculo.cor || '';
    inputAno.value = c.veiculo.ano || '';
    definirCombustivel(combustivelPercentual(c.veiculo) ?? COMBUSTIVEL_PADRAO);
    marcarRadio('ckPneus', c.veiculo.pneus);
    inputData.value = c.ocorrencia.data || '';
    inputHora.value = c.ocorrencia.hora || '';
    definirServico(c.ocorrencia.servico || '');
    inputRua.value = c.ocorrencia.rua || '';
    inputNumero.value = c.ocorrencia.numero || '';
    inputBairro.value = c.ocorrencia.bairro || '';
    inputCidade.value = c.ocorrencia.cidade || '';
    inputPertences.value = c.pertences || '';
    fotosForm = {};
    Object.entries(c.fotos || {}).forEach(([chave, fotoId]) => { if (fotoId) fotosForm[chave] = { id: fotoId }; });
    atualizarRelacao();
    renderFotosForm();
    btnSalvar.textContent = 'Salvar e ir para assinatura';
    mostrarFormulario();
  }

  function validar() {
    limparErros();
    const erros = [];
    const marcarErro = (campo, msg) => {
      const el = form.querySelector(`[data-ck-campo="${campo}"]`);
      if (el) el.classList.add('ck-erro');
      erros.push({ el, msg });
    };

    if (!inputNome.value.trim()) marcarErro('nome', 'Informe o nome do condutor.');
    if (inputCpf.value.trim() && !cpfValido(inputCpf.value)) marcarErro('cpf', 'CPF inválido.');
    if (!inputPlaca.value.trim()) marcarErro('placa', 'Informe a placa.');
    else if (!placaValida(inputPlaca.value)) marcarErro('placa', 'Placa inválida. Use ABC1234 ou ABC1D23.');
    const ano = inputAno.value.trim();
    if (ano && (!/^\d{4}$/.test(ano) || Number(ano) < 1950 || Number(ano) > new Date().getFullYear() + 1)) {
      marcarErro('ano', 'Ano do veículo inválido.');
    }
    if (!radiosValor('ckPneus')) marcarErro('pneus', 'Marque o estado dos pneus.');
    if (!inputData.value) marcarErro('data', 'Informe a data.');
    if (!inputHora.value) marcarErro('hora', 'Informe a hora.');
    const faltando = POSICOES_FOTO.filter(p => !fotoPreenchida(p.chave));
    if (faltando.length) {
      marcarErro('fotos', faltando.length === 1
        ? `Falta a foto: ${faltando[0].rotulo}.`
        : `Faltam ${faltando.length} fotos do veículo.`);
    }

    if (erros.length) {
      toast(erros[0].msg);
      if (erros[0].el) erros[0].el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
    return true;
  }

  let salvando = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (salvando || !validar()) return;
    salvando = true;
    btnSalvar.disabled = true;

    const novasFotos = []; // ids gravados nesta operação (para desfazer se der erro)
    const fotosSubstituidas = [];
    try {
      const fotos = {};
      for (const p of POSICOES_FOTO) {
        const estado = fotosForm[p.chave];
        if (estado.blob) {
          const id = `foto_${gerarId()}`;
          await salvarFoto(id, estado.blob);
          novasFotos.push(id);
          fotos[p.chave] = id;
          if (estado.idAnterior) fotosSubstituidas.push(estado.idAnterior);
        } else {
          fotos[p.chave] = estado.id;
        }
      }

      const idEdicao = inputEditingId.value;
      const lista = getChecklists();
      const existente = lista.find(c => c.id === idEdicao);
      const agora = new Date().toISOString();
      const registro = {
        id: existente ? existente.id : gerarId(),
        numero: existente && existente.numero ? existente.numero : proximoNumeroLaudo(),
        criadoEm: existente ? existente.criadoEm : agora,
        atualizadoEm: agora,
        condutor: {
          nome: inputNome.value.trim(),
          cpf: inputCpf.value.replace(/\D/g, ''),
          relacao: inputProprietario.checked ? 'proprietario' : 'outros',
          relacaoOutros: inputProprietario.checked ? '' : inputRelacaoOutros.value.trim(),
        },
        veiculo: {
          placa: normalizarPlaca(inputPlaca.value),
          marca: inputMarca.value.trim(),
          modelo: inputModelo.value.trim(),
          cor: inputCor.value.trim(),
          ano: inputAno.value.trim(),
          combustivelPct: Number(inputCombustivel.value),
          pneus: radiosValor('ckPneus'),
        },
        ocorrencia: {
          data: inputData.value,
          hora: inputHora.value,
          servico: valorServico(),
          rua: inputRua.value.trim(),
          numero: inputNumero.value.trim(),
          bairro: inputBairro.value.trim(),
          cidade: inputCidade.value.trim(),
        },
        pertences: inputPertences.value.trim(),
        fotos,
      };

      if (existente) Object.assign(existente, registro);
      else lista.unshift(registro);
      setChecklists(lista);

      // Só apaga as fotos antigas depois que o checklist novo já está salvo
      if (fotosSubstituidas.length) excluirFotos(fotosSubstituidas).catch(e => console.error(e));
      pedirArmazenamentoPersistente();

      toast(existente ? 'Checklist atualizado.' : 'Checklist salvo.');
      fotosForm = {};
      abrirDetalhe(registro.id);
    } catch (e) {
      console.error('Erro ao salvar checklist', e);
      if (novasFotos.length) excluirFotos(novasFotos).catch(() => {});
      const semEspaco = e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''));
      toast(semEspaco ? 'Sem espaço no celular para salvar as fotos.' : 'Erro ao salvar o checklist.');
    } finally {
      salvando = false;
      btnSalvar.disabled = false;
    }
  });

  btnNovo.addEventListener('click', novoChecklist);
  btnCancelar.addEventListener('click', () => {
    fotosForm = {};
    if (inputEditingId.value) abrirDetalhe(inputEditingId.value);
    else mostrarLista();
  });

  inputProprietario.addEventListener('change', atualizarRelacao);
  selectServico.addEventListener('change', () => {
    atualizarServicoOutro();
    if (selectServico.value === '__outro__') inputServicoOutro.focus();
  });
  btnLocalizacao.addEventListener('click', () => preencherLocalAtual({ manual: true }));
  form.querySelectorAll('input[name="ckPneus"]').forEach(r => r.addEventListener('change', () => {
    form.querySelector('[data-ck-campo="pneus"]').classList.remove('ck-erro');
  }));
  form.querySelectorAll('[data-ck-campo] input').forEach(inp => inp.addEventListener('input', () => {
    const campo = inp.closest('[data-ck-campo]');
    if (campo && campo.dataset.ckCampo !== 'fotos') campo.classList.remove('ck-erro');
  }));

  inputCpf.addEventListener('input', () => { inputCpf.value = formatarCpf(inputCpf.value); });
  inputAno.addEventListener('input', () => { inputAno.value = inputAno.value.replace(/\D/g, '').slice(0, 4); });
  inputPlaca.addEventListener('input', () => {
    const pos = inputPlaca.selectionStart;
    inputPlaca.value = inputPlaca.value.toUpperCase();
    inputPlaca.setSelectionRange(pos, pos);
  });

  // ---------- Número do laudo ----------
  // Sequencial simples (0001, 0002...) só para identificar o laudo. Guarda o último número usado.

  function proximoNumeroLaudo() {
    const maiorExistente = getChecklists().reduce((m, c) => Math.max(m, Number(c.numero) || 0), 0);
    const ultimo = Math.max(Number(localStorage.getItem(STORAGE_KEY_SEQ)) || 0, maiorExistente);
    const proximo = ultimo + 1;
    localStorage.setItem(STORAGE_KEY_SEQ, String(proximo));
    return proximo;
  }

  // Checklists criados antes da numeração recebem número na ordem em que foram criados
  function numerarChecklistsAntigos() {
    const lista = getChecklists();
    const semNumero = lista.filter(c => !c.numero)
      .sort((a, b) => String(a.criadoEm || '').localeCompare(String(b.criadoEm || '')));
    if (!semNumero.length) return;
    semNumero.forEach(c => { c.numero = proximoNumeroLaudo(); });
    setChecklists(lista);
  }

  function numeroLaudo(c) {
    return String(c.numero || 0).padStart(4, '0');
  }

  // ---------- Endereço da ocorrência ----------
  // Checklists antigos guardavam "rua, número - bairro" tudo no campo rua.
  function enderecoLocal(o) {
    return o.numero ? `${o.rua || ''}, ${o.numero}`.replace(/^, /, 'Nº ') : (o.rua || '');
  }

  // ---------- Status da assinatura ----------
  // pendente: ainda não assinado (pode editar à vontade)
  // assinado / sem_assinatura: travado — para editar, a assinatura é descartada

  function statusChecklist(c) {
    if (!c.assinatura) return 'pendente';
    return c.assinatura.status === 'sem_assinatura' ? 'sem_assinatura' : 'assinado';
  }

  const STATUS_INFO = {
    pendente: { texto: 'Aguardando assinatura', classe: 'pendente' },
    assinado: { texto: 'Assinado', classe: 'assinado' },
    sem_assinatura: { texto: 'Sem assinatura', classe: 'sem-assinatura' },
  };

  function formatarDataHoraIso(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function formatarLocalGps(local) {
    if (!local) return '';
    return `${local.lat.toFixed(5)}, ${local.lng.toFixed(5)}`;
  }

  // Posição para registrar junto da assinatura: tenta por até 8s, senão segue sem
  function posicaoParaAssinatura() {
    return Promise.race([
      obterPosicao().then(c => ({ lat: c.latitude, lng: c.longitude, precisao: Math.round(c.accuracy || 0) })),
      new Promise(resolve => setTimeout(() => resolve(null), 8000)),
    ]).catch(() => null);
  }

  // ---------- Código de verificação (hash) ----------
  // SHA-256 dos dados do checklist + de cada foto + da imagem da assinatura. Qualquer
  // alteração posterior em dados, fotos ou assinatura gera um código diferente.

  async function sha256Hex(dados) {
    const digest = await crypto.subtle.digest('SHA-256', dados);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function calcularHash(c, assinaturaMeta, imagemBlob) {
    if (!(window.crypto && crypto.subtle)) return null; // só disponível em HTTPS/localhost
    const fotos = [];
    for (const p of POSICOES_FOTO) {
      const blob = await lerFoto((c.fotos || {})[p.chave]);
      fotos.push(blob ? await sha256Hex(await blob.arrayBuffer()) : '-');
    }
    const imagem = imagemBlob ? await sha256Hex(await imagemBlob.arrayBuffer()) : '-';
    const conteudo = JSON.stringify({
      numero: c.numero, condutor: c.condutor, veiculo: c.veiculo, ocorrencia: c.ocorrencia,
      pertences: c.pertences, fotos, assinatura: { ...assinaturaMeta, imagem },
    });
    return sha256Hex(new TextEncoder().encode(conteudo));
  }

  // ---------- Motorista do reboque (Config) ----------

  function getMotorista() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_MOTORISTA);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  const inputMotoristaNome = document.getElementById('motoristaNomeConfig');
  const motoristaPreviewBox = document.getElementById('motoristaAssPreviewBox');
  const motoristaPreview = document.getElementById('motoristaAssPreview');
  const motoristaPadBox = document.getElementById('motoristaAssPadBox');
  const padMotorista = window.CriarPadAssinatura(document.getElementById('ckPadMotorista'));
  let refazendoAssMotorista = false;

  function renderMotoristaConfig() {
    const m = getMotorista();
    inputMotoristaNome.value = m.nome || '';
    const temAssinatura = !!m.assinatura && !refazendoAssMotorista;
    motoristaPreviewBox.hidden = !temAssinatura;
    motoristaPadBox.hidden = temAssinatura;
    if (temAssinatura) motoristaPreview.src = m.assinatura;
    else requestAnimationFrame(() => padMotorista.redimensionar());
  }

  document.getElementById('btnRefazerAssMotorista').addEventListener('click', () => {
    refazendoAssMotorista = true;
    padMotorista.limpar();
    renderMotoristaConfig();
  });
  document.getElementById('ckPadMotoristaLimpar').addEventListener('click', () => padMotorista.limpar());
  document.getElementById('btnSalvarMotorista').addEventListener('click', () => {
    const atual = getMotorista();
    const nome = inputMotoristaNome.value.trim();
    let assinatura = atual.assinatura || null;
    if (refazendoAssMotorista || !assinatura) {
      if (!padMotorista.vazio()) assinatura = padMotorista.paraDataUrl();
      else if (refazendoAssMotorista) { toast('Desenhe a assinatura antes de salvar.'); return; }
    }
    if (!nome) { toast('Informe o nome do motorista.'); return; }
    localStorage.setItem(STORAGE_KEY_MOTORISTA, JSON.stringify({ nome, assinatura }));
    refazendoAssMotorista = false;
    padMotorista.limpar();
    renderMotoristaConfig();
    toast(assinatura ? 'Motorista salvo.' : 'Nome salvo. Desenhe a assinatura para usar nos laudos.');
  });

  // ---------- Detalhe do checklist (assinatura + PDF) ----------

  const areaDetalhe = document.getElementById('ckDetalheArea');
  const detStatus = document.getElementById('ckDetStatus');
  const docEl = document.getElementById('ckDoc');
  const detAssinar = document.getElementById('ckDetAssinar');
  const inputAssNome = document.getElementById('ckAssNome');
  const semAssBox = document.getElementById('ckSemAssBox');
  const inputSemAssObs = document.getElementById('ckSemAssObs');
  const btnConfirmarAss = document.getElementById('ckBtnConfirmarAss');
  const btnConfirmarSemAss = document.getElementById('ckBtnConfirmarSemAss');
  const btnCompartilharPdf = document.getElementById('ckBtnCompartilharPdf');
  const btnVerPdf = document.getElementById('ckBtnVerPdf');
  const btnVerPdfTexto = document.getElementById('ckBtnVerPdfTexto');
  const btnEditar = document.getElementById('ckBtnEditar');
  const btnEditarTexto = document.getElementById('ckBtnEditarTexto');
  const padCondutor = window.CriarPadAssinatura(document.getElementById('ckPadCondutor'));

  let idDetalhe = null;
  let urlsDetalhe = [];
  let confirmandoDesbloqueio = false;
  let timerDesbloqueio = null;

  function checklistDetalhe() {
    return getChecklists().find(c => c.id === idDetalhe) || null;
  }

  function abrirDetalhe(id) {
    idDetalhe = id;
    confirmandoDesbloqueio = false;
    areaLista.hidden = true;
    form.hidden = true;
    areaDetalhe.hidden = false;
    padCondutor.limpar();
    semAssBox.hidden = true;
    inputSemAssObs.value = '';
    areaDetalhe.querySelectorAll('input[name="ckMotivo"]').forEach(r => { r.checked = false; });
    renderDetalhe();
    window.scrollTo(0, 0);
  }

  // Campo do documento: rótulo pequeno em cima, valor embaixo. `col` = colunas ocupadas (de 6).
  function campoDoc(rotulo, valor, col) {
    return `<div class="ck-doc-campo c${col}"><span>${escapeHtml(rotulo)}</span><strong>${escapeHtml(valor || '—')}</strong></div>`;
  }

  // Monta o laudo no mesmo formato do PDF (cabeçalho da empresa, seções, fotos e assinaturas)
  function htmlDocumento(c) {
    const v = c.veiculo || {};
    const o = c.ocorrencia || {};
    const a = c.assinatura || null;
    const status = statusChecklist(c);
    const pct = combustivelPercentual(v);
    const proprietario = c.condutor.relacao === 'outros' ? 'Não' : 'Sim';
    const motorista = getMotorista();

    const pneus = ['novos', 'bons', 'ruins'].map(p =>
      `<span class="ck-doc-check${v.pneus === p ? ' marcado' : ''}">${ROTULO_PNEUS[p]}</span>`).join('');

    let assCondutor;
    if (status === 'assinado') {
      assCondutor = `
        <div class="ck-doc-ass-area"><img data-ass-condutor alt="Assinatura do condutor"></div>
        <div class="ck-doc-ass-linha"></div>
        <strong>${escapeHtml(a.nome || c.condutor.nome)}</strong>
        <span>Condutor do veículo</span>
        <small>Assinado eletronicamente em ${escapeHtml(formatarDataHoraIso(a.dataHora))}</small>`;
    } else if (status === 'sem_assinatura') {
      assCondutor = `
        <div class="ck-doc-ass-area ck-doc-ass-recusa">Não assinado: ${escapeHtml(a.motivo || '')}${a.observacao ? `<br><em>${escapeHtml(a.observacao)}</em>` : ''}</div>
        <div class="ck-doc-ass-linha"></div>
        <strong>${escapeHtml(c.condutor.nome)}</strong>
        <span>Condutor do veículo</span>
        <small>Registrado em ${escapeHtml(formatarDataHoraIso(a.dataHora))}</small>`;
    } else {
      assCondutor = `
        <div class="ck-doc-ass-area ck-doc-ass-vazia">Assinatura abaixo</div>
        <div class="ck-doc-ass-linha"></div>
        <strong>${escapeHtml(c.condutor.nome)}</strong>
        <span>Condutor do veículo</span>`;
    }

    return `
      <header class="ck-doc-cab">
        <img src="images/logo-jbatista-completo.png" alt="J. Batista Guincho">
        <div class="ck-doc-empresa">
          <strong>${escapeHtml(EMPRESA.nome)}</strong>
          <span>${escapeHtml(EMPRESA.endereco)}</span>
          <span>${escapeHtml(EMPRESA.cidade)} · ${escapeHtml(EMPRESA.telefone)}</span>
        </div>
        <div class="ck-doc-num"><span>Laudo Nº</span><strong>${numeroLaudo(c)}</strong></div>
      </header>
      <div class="ck-doc-corpo">
        <h1 class="ck-doc-titulo">Laudo Preliminar de Assistência</h1>

        <h2>Condutor do veículo</h2>
        <div class="ck-doc-grid">
          ${campoDoc('Nome', c.condutor.nome, 6)}
          ${campoDoc('CPF', c.condutor.cpf ? formatarCpf(c.condutor.cpf) : '', 3)}
          ${campoDoc('Proprietário', proprietario, 3)}
          ${c.condutor.solicitante ? campoDoc('Solicitante', c.condutor.solicitante, 6) : ''}
          ${c.condutor.relacao === 'outros' && c.condutor.relacaoOutros ? campoDoc('Relação com o veículo', c.condutor.relacaoOutros, 6) : ''}
        </div>

        <h2>Veículo</h2>
        <div class="ck-doc-grid">
          ${campoDoc('Placa', v.placa, 2)}
          ${campoDoc('Marca', v.marca, 2)}
          ${campoDoc('Modelo', v.modelo, 2)}
          ${campoDoc('Cor', v.cor, 2)}
          ${campoDoc('Ano', v.ano, 2)}
          ${campoDoc('Combustível', pct != null ? `${pct}%` : '', 2)}
          <div class="ck-doc-campo c6"><span>Pneus</span><div class="ck-doc-checks">${pneus}</div></div>
        </div>

        <h2>Dados da ocorrência</h2>
        <div class="ck-doc-grid">
          ${campoDoc('Data e hora', `${formatarDataBr(o.data)}${o.hora ? ` ${o.hora}` : ''}`, 3)}
          ${campoDoc('Serviço', o.servico, 3)}
          ${campoDoc('Local', enderecoLocal(o), 6)}
          ${campoDoc('Bairro', o.bairro, 3)}
          ${campoDoc('Cidade', o.cidade, 3)}
          ${o.referencia ? campoDoc('Ponto de referência', o.referencia, 6) : ''}
        </div>

        <h2>Objetos e pertences</h2>
        <p class="ck-doc-texto">${escapeHtml(c.pertences || 'Nenhum declarado.')}</p>

        <h2>Registro fotográfico</h2>
        <div class="ck-doc-fotos">
          ${POSICOES_FOTO.map(p => `<figure><div data-foto="${p.chave}"></div><figcaption>${p.rotulo}</figcaption></figure>`).join('')}
        </div>

        <p class="ck-doc-declaracao">${escapeHtml(DECLARACAO)}</p>

        <div class="ck-doc-assinaturas">
          <div class="ck-doc-ass">${assCondutor}</div>
          <div class="ck-doc-ass">
            <div class="ck-doc-ass-area">${motorista.assinatura ? `<img src="${escapeHtml(motorista.assinatura)}" alt="Assinatura do motorista">` : ''}</div>
            <div class="ck-doc-ass-linha"></div>
            <strong>${escapeHtml(motorista.nome || '')}</strong>
            <span>Motorista do reboque</span>
          </div>
        </div>
      </div>`;
  }

  function renderDetalhe() {
    const c = checklistDetalhe();
    if (!c) { mostrarLista(); return; }
    const status = statusChecklist(c);
    const info = STATUS_INFO[status];

    detStatus.textContent = info.texto;
    detStatus.className = `ck-status ${info.classe}`;

    liberarUrls(urlsDetalhe);
    docEl.innerHTML = htmlDocumento(c);

    POSICOES_FOTO.forEach(p => {
      lerFoto((c.fotos || {})[p.chave]).then(blob => {
        const el = docEl.querySelector(`[data-foto="${p.chave}"]`);
        if (!blob || !el) return;
        const url = URL.createObjectURL(blob);
        urlsDetalhe.push(url);
        el.style.backgroundImage = `url("${url}")`;
      }).catch(() => {});
    });
    if (c.assinatura && c.assinatura.imagemId) {
      lerFoto(c.assinatura.imagemId).then(blob => {
        const img = docEl.querySelector('[data-ass-condutor]');
        if (!blob || !img) return;
        const url = URL.createObjectURL(blob);
        urlsDetalhe.push(url);
        img.src = url;
      }).catch(() => {});
    }

    const pendente = status === 'pendente';
    detAssinar.hidden = !pendente;
    btnCompartilharPdf.hidden = pendente;
    btnVerPdfTexto.textContent = pendente ? 'Ver prévia do PDF' : 'Ver PDF';
    btnEditarTexto.textContent = pendente ? 'Editar checklist' : 'Editar (remove a assinatura)';
    btnEditar.classList.remove('confirmando');

    if (pendente) {
      inputAssNome.value = c.condutor.nome || '';
      requestAnimationFrame(() => padCondutor.redimensionar());
    }
  }

  let registrandoAssinatura = false;

  async function registrarAssinatura(semAssinatura) {
    if (registrandoAssinatura) return;
    const c = checklistDetalhe();
    if (!c) return;
    let motivo = '';
    let imagemBlob = null;
    if (semAssinatura) {
      const marcado = areaDetalhe.querySelector('input[name="ckMotivo"]:checked');
      if (!marcado) { toast('Escolha o motivo.'); return; }
      motivo = marcado.value;
      if (motivo === 'Outro' && !inputSemAssObs.value.trim()) { toast('Descreva o motivo na observação.'); inputSemAssObs.focus(); return; }
    } else {
      if (!inputAssNome.value.trim()) { toast('Informe o nome de quem assina.'); inputAssNome.focus(); return; }
      if (padCondutor.vazio()) { toast('Peça para o cliente assinar no quadro.'); return; }
      imagemBlob = await padCondutor.paraPng();
    }

    registrandoAssinatura = true;
    const botao = semAssinatura ? btnConfirmarSemAss : btnConfirmarAss;
    const textoOriginal = botao.textContent;
    botao.disabled = true;
    botao.textContent = 'Registrando...';
    let imagemId = null;
    try {
      const local = await posicaoParaAssinatura();
      const meta = semAssinatura
        ? { status: 'sem_assinatura', motivo, observacao: inputSemAssObs.value.trim(), dataHora: new Date().toISOString(), local }
        : { status: 'assinado', nome: inputAssNome.value.trim(), cpf: c.condutor.cpf || '', dataHora: new Date().toISOString(), local };
      if (imagemBlob) {
        imagemId = `assin_${gerarId()}`;
        await salvarFoto(imagemId, imagemBlob);
        meta.imagemId = imagemId;
      }
      meta.hash = await calcularHash(c, { ...meta, imagemId: undefined, hash: undefined }, imagemBlob).catch(() => null);

      const lista = getChecklists();
      const alvo = lista.find(x => x.id === c.id);
      alvo.assinatura = meta;
      setChecklists(lista);
      toast(semAssinatura ? 'Registrado sem assinatura.' : 'Assinatura registrada.');
      renderDetalhe();
      window.scrollTo(0, 0);
    } catch (e) {
      console.error('Erro ao registrar assinatura', e);
      if (imagemId) excluirFotos([imagemId]).catch(() => {});
      toast('Erro ao registrar. Tente de novo.');
    } finally {
      registrandoAssinatura = false;
      botao.disabled = false;
      botao.textContent = textoOriginal;
    }
  }

  // Editar um checklist assinado descarta a assinatura (pede dois toques para confirmar)
  function tratarEditar() {
    const c = checklistDetalhe();
    if (!c) return;
    if (statusChecklist(c) === 'pendente') { carregarParaEdicao(c.id); return; }
    if (!confirmandoDesbloqueio) {
      confirmandoDesbloqueio = true;
      btnEditar.classList.add('confirmando');
      btnEditarTexto.textContent = 'Toque de novo: a assinatura será apagada';
      clearTimeout(timerDesbloqueio);
      timerDesbloqueio = setTimeout(() => {
        confirmandoDesbloqueio = false;
        btnEditar.classList.remove('confirmando');
        btnEditarTexto.textContent = 'Editar (remove a assinatura)';
      }, 4000);
      return;
    }
    clearTimeout(timerDesbloqueio);
    confirmandoDesbloqueio = false;
    const lista = getChecklists();
    const alvo = lista.find(x => x.id === c.id);
    const imagemAntiga = alvo.assinatura && alvo.assinatura.imagemId;
    delete alvo.assinatura;
    setChecklists(lista);
    if (imagemAntiga) excluirFotos([imagemAntiga]).catch(() => {});
    toast('Assinatura removida. Depois de editar, colete uma nova.');
    carregarParaEdicao(c.id);
  }

  // ---------- PDF do laudo ----------

  async function montarPdf(c) {
    const status = statusChecklist(c);
    const v = c.veiculo || {};
    const o = c.ocorrencia || {};
    const a = c.assinatura || {};
    const motorista = getMotorista();
    const app = window.GuinchoApp || {};

    const fotos = [];
    for (const p of POSICOES_FOTO) {
      const blob = await lerFoto((c.fotos || {})[p.chave]).catch(() => null);
      fotos.push({ rotulo: p.rotulo, bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null, tipo: blob ? blob.type : '' });
    }
    let bytesAssCondutor = null;
    if (a.imagemId) {
      const blob = await lerFoto(a.imagemId).catch(() => null);
      if (blob) bytesAssCondutor = new Uint8Array(await blob.arrayBuffer());
    }
    let bytesAssMotorista = null;
    if (motorista.assinatura) {
      bytesAssMotorista = new Uint8Array(await (await fetch(motorista.assinatura)).arrayBuffer());
    }

    const proprietario = c.condutor.relacao === 'outros' ? 'Não' : 'Sim';
    const condutor = [[
      { label: 'Nome', valor: c.condutor.nome, fracao: 0.5 },
      { label: 'CPF', valor: c.condutor.cpf ? formatarCpf(c.condutor.cpf) : '', fracao: 0.25 },
      { label: 'Proprietário', valor: proprietario, fracao: 0.25 },
    ]];
    const linha2 = [];
    if (c.condutor.solicitante) linha2.push({ label: 'Solicitante', valor: c.condutor.solicitante, fracao: 0.5 });
    if (c.condutor.relacao === 'outros') linha2.push({ label: 'Relação com o veículo', valor: c.condutor.relacaoOutros, fracao: 0.5 });
    if (linha2.length) condutor.push(linha2);

    const veiculo = [[
      { label: 'Placa', valor: v.placa, fracao: 0.18 },
      { label: 'Marca', valor: v.marca, fracao: 0.24 },
      { label: 'Modelo', valor: v.modelo, fracao: 0.28 },
      { label: 'Cor', valor: v.cor, fracao: 0.18 },
      { label: 'Ano', valor: v.ano, fracao: 0.12 },
    ]];
    const ocorrencia = [
      [
        { label: 'Data e hora', valor: `${formatarDataBr(o.data)}${o.hora ? ` ${o.hora}` : ''}`, fracao: 0.5 },
        { label: 'Serviço', valor: o.servico, fracao: 0.5 },
      ],
      [{ label: 'Local', valor: enderecoLocal(o), fracao: 1 }],
      [
        { label: 'Bairro', valor: o.bairro, fracao: 0.5 },
        { label: 'Cidade', valor: o.cidade, fracao: 0.5 },
      ],
    ];
    if (o.referencia) ocorrencia.push([{ label: 'Ponto de referência', valor: o.referencia, fracao: 1 }]);

    const bytes = await window.PdfExport.gerarBytesLaudo({
      logoBytes: app.obterLogoBytes ? await app.obterLogoBytes() : null,
      numero: numeroLaudo(c),
      empresa: EMPRESA,
      status,
      condutor,
      veiculo,
      combustivelPct: combustivelPercentual(v),
      pneus: v.pneus || '',
      ocorrencia,
      pertences: c.pertences || '',
      declaracao: DECLARACAO,
      assCondutor: {
        bytes: bytesAssCondutor,
        nome: status === 'assinado' ? a.nome : c.condutor.nome,
        quando: formatarDataHoraIso(a.dataHora),
        local: formatarLocalGps(a.local),
        motivo: a.motivo,
        observacao: a.observacao,
      },
      assMotorista: { bytes: bytesAssMotorista, nome: motorista.nome || '' },
      hash: a.hash || null,
      fotos,
    });
    const nome = `laudo-${numeroLaudo(c)}-${(v.placa || 'veiculo').toLowerCase()}${status === 'pendente' ? '-previa' : ''}.pdf`;
    return { blob: new Blob([bytes], { type: 'application/pdf' }), nome };
  }

  let gerandoPdf = false;
  async function acaoPdf(compartilhar) {
    if (gerandoPdf) return;
    const c = checklistDetalhe();
    if (!c) return;
    gerandoPdf = true;
    const botao = compartilhar ? btnCompartilharPdf : btnVerPdf;
    botao.disabled = true;
    // Abre a aba antes de gerar: navegadores de celular bloqueiam window.open fora do toque
    const aba = compartilhar ? null : window.open('', '_blank');
    try {
      const { blob, nome } = await montarPdf(c);
      const app = window.GuinchoApp || {};
      if (compartilhar) {
        await app.compartilharOuBaixarArquivo(blob, nome, `Laudo ${numeroLaudo(c)} - ${c.veiculo.placa}`, 'PDF baixado!');
      } else {
        const url = URL.createObjectURL(blob);
        if (aba) aba.location.href = url;
        else app.baixarArquivo(blob, nome, 'PDF baixado!');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      console.error('Erro ao gerar PDF do laudo', e);
      if (aba) aba.close();
      toast('Erro ao gerar o PDF.');
    } finally {
      gerandoPdf = false;
      botao.disabled = false;
    }
  }

  document.getElementById('ckDetVoltar').addEventListener('click', () => mostrarLista());
  document.getElementById('ckPadLimpar').addEventListener('click', () => padCondutor.limpar());
  document.getElementById('ckBtnSemAss').addEventListener('click', () => {
    semAssBox.hidden = !semAssBox.hidden;
    if (!semAssBox.hidden) semAssBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  btnConfirmarAss.addEventListener('click', () => registrarAssinatura(false));
  btnConfirmarSemAss.addEventListener('click', () => registrarAssinatura(true));
  btnCompartilharPdf.addEventListener('click', () => acaoPdf(true));
  btnVerPdf.addEventListener('click', () => acaoPdf(false));
  btnEditar.addEventListener('click', tratarEditar);

  // ---------- Lista ----------

  let urlsMiniaturas = [];
  let idConfirmandoExclusao = null;
  let timerConfirmacao = null;

  function renderLista() {
    liberarUrls(urlsMiniaturas);
    const lista = getChecklists();
    vazioEl.hidden = lista.length > 0;
    listaEl.innerHTML = lista.map(c => {
      const v = c.veiculo || {};
      const veiculoDesc = [v.marca, v.modelo, v.cor, v.ano].filter(Boolean).join(' · ');
      const confirmando = idConfirmandoExclusao === c.id;
      const info = STATUS_INFO[statusChecklist(c)];
      return `
        <div class="registro-card" data-id="${c.id}">
          <div class="ck-card-topo">
            <span class="ck-card-numero">Nº ${numeroLaudo(c)}</span>
            <span class="ck-status ${info.classe}">${info.texto}</span>
          </div>
          <div class="linha-topo">
            <span class="nome">${escapeHtml(v.placa || 'Sem placa')}</span>
            <span class="valor">${escapeHtml(formatarDataBr(c.ocorrencia.data))}</span>
          </div>
          ${veiculoDesc ? `<div class="valores-detalhe">${escapeHtml(veiculoDesc)}</div>` : ''}
          <div class="data">${escapeHtml(c.condutor.nome)}${c.ocorrencia.hora ? ` · ${escapeHtml(c.ocorrencia.hora)}` : ''} · Comb.: ${combustivelPercentual(v) != null ? `${combustivelPercentual(v)}%` : '-'} · Pneus: ${ROTULO_PNEUS[v.pneus] || '-'}</div>
          ${c.ocorrencia.servico ? `<div class="descricao">${escapeHtml(c.ocorrencia.servico)}</div>` : ''}
          <div class="ck-miniaturas">
            ${POSICOES_FOTO.map(p => `<span data-foto-id="${escapeHtml((c.fotos || {})[p.chave] || '')}" title="${p.rotulo}"></span>`).join('')}
          </div>
          <div class="card-acoes">
            <button type="button" class="btn-acao btn-editar" data-id="${c.id}"><svg class="icon"><use href="#icon-edit"></use></svg> Abrir</button>
            <button type="button" class="btn-acao btn-excluir-card${confirmando ? ' confirmando' : ''}" data-id="${c.id}">${confirmando ? 'Confirmar exclusão?' : '<svg class="icon"><use href="#icon-trash"></use></svg> Excluir'}</button>
          </div>
        </div>
      `;
    }).join('');

    listaEl.querySelectorAll('.ck-miniaturas span[data-foto-id]').forEach(el => {
      const id = el.dataset.fotoId;
      if (!id) return;
      lerFoto(id).then(blob => {
        if (!blob || !el.isConnected) return;
        const url = URL.createObjectURL(blob);
        urlsMiniaturas.push(url);
        el.style.backgroundImage = `url("${url}")`;
      }).catch(e => console.error('Erro ao carregar miniatura', e));
    });

    listaEl.querySelectorAll('.registro-card').forEach(card => {
      card.addEventListener('click', () => abrirDetalhe(card.dataset.id));
    });
    listaEl.querySelectorAll('.btn-excluir-card').forEach(btn => {
      btn.addEventListener('click', (ev) => { ev.stopPropagation(); tratarExclusao(btn.dataset.id); });
    });
  }

  function tratarExclusao(id) {
    if (idConfirmandoExclusao !== id) {
      idConfirmandoExclusao = id;
      clearTimeout(timerConfirmacao);
      timerConfirmacao = setTimeout(() => { idConfirmandoExclusao = null; renderLista(); }, 3000);
      renderLista();
      return;
    }
    clearTimeout(timerConfirmacao);
    idConfirmandoExclusao = null;
    const lista = getChecklists();
    const alvo = lista.find(c => c.id === id);
    setChecklists(lista.filter(c => c.id !== id));
    if (alvo) {
      const ids = Object.values(alvo.fotos || {}).filter(Boolean);
      if (alvo.assinatura && alvo.assinatura.imagemId) ids.push(alvo.assinatura.imagemId);
      excluirFotos(ids).catch(e => console.error(e));
    }
    renderLista();
    toast('Checklist excluído.');
  }

  // ---------- Integração com a navegação do app ----------

  numerarChecklistsAntigos();

  window.GuinchoChecklist = {
    aoAbrir() {
      // Se havia um checklist em preenchimento ou aberto, mantém; senão mostra a lista.
      if (!form.hidden) return;
      if (!areaDetalhe.hidden) { renderDetalhe(); return; }
      renderLista();
    },
    aoAbrirConfig() {
      refazendoAssMotorista = false;
      renderMotoristaConfig();
    },
  };
})();
