/* MIA: interfaz de la demo. Usa el motor de engine.js (window.MIA). */
(function () {
  'use strict';
  const E = window.MIA;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clon = (o) => JSON.parse(JSON.stringify(o));

  const S = { ctx: null, sel: 0, ancla: null, copia: null, pend: null, play: null, ultimo: null, guionRes: null, ocupado: false, modo: 'tarea' };

  /* ---------- Contexto y aprobación ---------- */
  function pedirAprobacion(sol) {
    if ($('#auto').checked) return Promise.resolve({ ok: true, quien: 'automática (demo)' });
    return new Promise((resolve) => {
      S.pend = { sol, resolve };
      // se muestra lo ya registrado antes de pedir la decisión (petición, pasarela, agente, verificador)
      S.sel = S.ctx.registro.lineas.length; pintarRegistro();
      pintarAprob();
    });
  }

  function iniciar(politica) {
    S.ctx = E.crearContexto({ politica, agente: new E.AgenteSimulado('agente-simulado', '2.1', 'normal'), aprobador: pedirAprobacion });
    S.sel = S.ctx.registro.lineas.length;
    S.ancla = null; S.copia = null; S.ultimo = null; S.guionRes = null;
    $('#b-deshacer').disabled = true;
    ocultarMensajes();
  }

  function ocultarMensajes() {
    const v = $('#verif'); v.className = 'verif'; v.textContent = '';
    const r = $('#recon'); r.hidden = true; r.textContent = '';
  }

  function pintarAprob() {
    const caja = $('#aprob');
    if (!S.pend) { caja.hidden = true; caja.innerHTML = ''; return; }
    const s = S.pend.sol;
    let titulo = 'Aprobación humana pendiente', lineas = [];
    if (s.tipo === 'resultado') {
      titulo = 'Aprobación humana: resultado de ' + s.id;
      lineas = ['Informe: ' + s.informe.titulo, 'Incidencias: ' + s.informe.total + ', media ' + s.informe.media_horas + ' h, entorno ' + s.informe.entorno,
        'El verificador ya lo dio por bueno.' + (s.denegadas ? ' La pasarela denegó ' + s.denegadas + ' acción(es) del agente.' : '')];
    } else if (s.tipo === 'cambio_agente') {
      titulo = 'Aprobación humana: cambio de agente';
      lineas = ['De ' + s.de + ' a ' + s.a, 'Cambiar de agente o de versión es un cambio gobernado (C4).'];
    } else if (s.tipo === 'borrador') {
      titulo = 'Aprobación humana: borrador de ' + s.id;
      lineas = ['Contiene las respuestas de: ' + s.claves.join(', '), 'Valoración media: ' + s.valoracion_media + ' de 5', s.denegados ? 'La pasarela denegó ' + s.denegados + ' paso(s) del guion.' : 'No hubo pasos denegados.'];
    }
    caja.hidden = false;
    caja.innerHTML = '<h2>' + esc(titulo) + '</h2><ul>' + lineas.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
      '<div class="fila"><button class="btn" data-act="aprobar">Aprobar</button><button class="btn sec" data-act="rechazar">Rechazar</button></div>';
    caja.scrollIntoView({ block: 'nearest' });
  }

  function resolverAprob(ok) {
    if (!S.pend) return;
    const p = S.pend; S.pend = null; pintarAprob();
    p.resolve({ ok, quien: 'usuario' });
  }

  /* ---------- Pestañas ---------- */
  function pintarTarea() {
    const ag = S.ctx.agente;
    const u = S.ultimo;
    let res = '';
    if (u) {
      res = '<h3 style="margin-top:12px;font-size:14px">' + esc(u.titulo) + '</h3><div class="etapas">' +
        u.etapas.map((e, i) => (i ? '<span class="flecha">›</span>' : '') + '<span class="etapa ' + e.estado + '">' + esc(e.nombre) + '</span>').join('') + '</div>' +
        '<div class="resultado ' + u.estado + '"><b>' + esc(u.estado) + '.</b> ' + esc(u.motivo) + '</div>';
    }
    $('#tab-tarea').innerHTML =
      '<h2>Un agente crea un informe</h2>' +
      '<p class="nota">El agente tiene que crear un informe con el tiempo medio de resolución de incidencias. Cada petición pasa por la pasarela (C1), el agente actúa con las acciones que la política permite, el verificador recalcula el resultado (C2), una persona aprueba y todo queda en el registro (C3 y C4). Agente actual: <b>' + esc(ag.nombre + ' ' + ag.version) + '</b>.</p>' +
      '<div class="escenarios">' + E.ESCENARIOS.map((e) => '<button class="esc" data-act="esc" data-id="' + e.id + '"' + (S.ocupado ? ' disabled' : '') + '><b>' + esc(e.titulo) + '</b><span>' + esc(e.desc) + '</span></button>').join('') + '</div>' + res;
  }

  function pintarGuion() {
    const r = S.guionRes;
    $('#tab-guion').innerHTML =
      '<h2>Un guion gobierna al agente paso a paso</h2>' +
      '<p class="nota">Aquí el código decide el siguiente paso y el agente solo responde dentro de un paso: pregunta, valora, resume. Un cálculo lo hace código determinista, no el agente. La pasarela comprueba cada paso contra la política, y cada llamada al modelo queda registrada con su versión. Las respuestas del interlocutor son inventadas.</p>' +
      '<div class="opts">' +
      '<label>Respuestas del interlocutor<select id="o-perfil"><option value="concreta">Concretas</option><option value="vaga">Vagas (provocan una repregunta)</option></select></label>' +
      '<label>Modelo simulado<select id="o-modelo"><option value="A">modelo-simulado 1.0 (estricto)</option><option value="B">modelo-simulado 1.1 (indulgente)</option></select></label>' +
      '<label class="chk"><input type="checkbox" id="o-pp"> Añadir un paso que la política no permite</label>' +
      '<label class="chk"><input type="checkbox" id="o-cm"> Cambiar de modelo a mitad del guion</label>' +
      '</div>' +
      '<div class="fila"><button class="btn" data-act="guion"' + (S.ocupado ? ' disabled' : '') + '>Ejecutar el guion</button></div>' +
      (r ? '<div class="resultado ' + r.estado + '"><b>' + esc(r.estado) + '.</b> ' + esc(r.motivo) + '</div>' : '') +
      '<details style="margin-top:12px"><summary>Ver el guion (JSON)</summary><pre>' + esc(JSON.stringify(E.GUION_EJEMPLO, null, 2)) + '</pre></details>';
    // conservar las opciones elegidas entre pintados
    if (S.opts) { $('#o-perfil').value = S.opts.perfil; $('#o-modelo').value = S.opts.modelo; $('#o-pp').checked = S.opts.pp; $('#o-cm').checked = S.opts.cm; }
  }

  function pintarInfo() {
    $('#tab-info').innerHTML = '<div class="info">' +
      '<h2>Qué es esto</h2>' +
      '<p>Una capa de control es el camino por el que pasa todo lo que hace un agente de IA. Hace cumplir unas reglas antes, durante y después de que el agente actúe, y deja un registro que otra persona puede comprobar. No sustituye al agente ni al ingeniero: obliga a que el trabajo de la IA siga los procesos de la ingeniería del software.</p>' +
      '<h3>Las cuatro competencias que protege</h3>' +
      '<dl><dt>C1</dt><dd>Fijar el alcance y la autonomía de la tarea. Lo hace la pasarela con la política.</dd>' +
      '<dt>C2</dt><dd>Adaptar la revisión cuando el autor es un agente. Lo hace el verificador, que recalcula el resultado, y la aprobación humana.</dd>' +
      '<dt>C3</dt><dd>Registrar identidad, versión e intervención. Cada evento dice quién, con qué versión y quién aprobó.</dd>' +
      '<dt>C4</dt><dd>Incorporar o cambiar el agente como cambio gobernado. Cambiar de versión pide aprobación y queda registrado.</dd></dl>' +
      '<h3>Qué es real y qué es simulado</h3>' +
      '<p>Es real la política, la pasarela, el verificador, la aprobación y el registro con cadena de hashes SHA-256. Es simulado el agente, los datos y las respuestas del interlocutor. El registro que descargas tiene el mismo formato que el del prototipo en Python, así que se puede verificar con él.</p>' +
      '<h3>Límites que conviene tener presentes</h3>' +
      '<ul><li>La capa solo controla lo que pasa por ella. Si alguien usa un asistente fuera de la capa, no lo ve.</li>' +
      '<li>La cadena de hashes detecta que cambien o quiten líneas intermedias, pero no que quiten las últimas y recalculen todo. Para eso hace falta guardar el último hash fuera del registro (el ancla). Pruébalo con los botones de abajo.</li>' +
      '<li>Que el agente sea simulado significa que esta demo no prueba nada sobre agentes reales. Es una prueba de concepto para enseñar el diseño.</li>' +
      '<li>El guion de ejemplo es propio y sencillo. En un caso real, las políticas saldrían de ISO/IEC 38507 e ISO/IEC 42001 y de la normativa aplicable, y eso está por definir.</li></ul>' +
      '</div>';
  }

  /* ---------- Registro ---------- */
  function pintarRegistro() {
    const L = S.ctx.registro.lineas, n = L.length;
    if (S.sel > n) S.sel = n;
    if (S.sel < 0) S.sel = 0;
    $('#reg-n').textContent = '(' + n + ' eventos)';
    const rg = $('#r-rango'); rg.max = n; rg.value = S.sel;
    $('#r-pos').textContent = 'Evento ' + S.sel + ' de ' + n;
    $('#tabla').querySelector('tbody').innerHTML = L.map((l, i) => {
      const cls = i + 1 === S.sel ? 'act' : (i + 1 > S.sel ? 'fut' : '');
      return '<tr class="' + cls + '" data-i="' + (i + 1) + '"><td>' + l.seq + '</td><td>' + esc(l.hora.slice(11)) + '</td><td>' + esc(l.id_tarea) + '</td><td>' + esc(E.resumenEvento(l)) + '</td><td class="h">' + esc(l.hash.slice(0, 8)) + '</td></tr>';
    }).join('');
    const fila = $('#tabla tr.act'), caja = $('.tabla-caja');
    if (fila && caja) caja.scrollTop = Math.max(0, fila.offsetTop - caja.clientHeight / 2);
    $('#ev-json').textContent = S.sel ? JSON.stringify(L[S.sel - 1], null, 2) : 'Aún no hay eventos.';
    // fichas del guion: solo si hay eventos con nodo
    const cuentas = {}; let activo = null, hay = false;
    const CUENTAN = ['guion_inicio', 'paso_inicio', 'aprobacion', 'resultado'];
    L.forEach((l, i) => { if (l.datos && l.datos.nodo) { hay = true; if (i + 1 <= S.sel && CUENTAN.includes(l.tipo)) { cuentas[l.datos.nodo] = (cuentas[l.datos.nodo] || 0) + 1; } } });
    const sel = S.sel ? L[S.sel - 1] : null;
    if (sel && sel.datos && sel.datos.nodo) activo = sel.datos.nodo;
    else if (sel) { for (let i = S.sel - 1; i >= 0; i--) { if (L[i].datos && L[i].datos.nodo && L[i].id_tarea === sel.id_tarea) { activo = L[i].datos.nodo; break; } } }
    const ch = $('#chips'); ch.hidden = !hay;
    if (hay) ch.innerHTML = '<span class="nota" style="margin:0 6px 0 0">Nodo del guion:</span>' + E.NODOS.concat(cuentas.no_permitido ? ['no_permitido'] : []).map((nd, i) => (i ? '<span class="flecha">›</span>' : '') + '<span class="chip' + (nd === activo ? ' act' : '') + (nd === 'no_permitido' ? ' mal' : '') + '">' + (nd === 'no_permitido' ? 'denegado' : nd) + (cuentas[nd] ? '<i>' + cuentas[nd] + '</i>' : '') + '</span>').join('');
    $('#ancla-txt').textContent = S.ancla ? 'Ancla guardada: evento ' + S.ancla.seq + ', hash ' + S.ancla.hash.slice(0, 16) + '…' : '';
  }

  function pintarTodo() { pintarTarea(); pintarGuion(); pintarRegistro(); }
  function irAlFinal() { S.sel = S.ctx.registro.lineas.length; pintarTodo(); }

  /* ---------- Acciones ---------- */
  async function correrEscenario(id) {
    if (S.ocupado) return;
    const e = E.ESCENARIOS.find((x) => x.id === id);
    S.ocupado = true; pintarTarea(); ocultarMensajes();
    try {
      if (e.tipo === 'cambio') {
        const nuevo = new E.AgenteSimulado('agente-simulado', S.ctx.agente.version === '2.1' ? '2.2' : '2.1', 'normal');
        const r = await E.cambiarAgente(S.ctx, nuevo, 'AGENTE', true, 'Versión corregida');
        S.ultimo = { titulo: e.titulo, estado: r.ok ? 'aceptado' : 'rechazado', motivo: r.ok ? 'Cambio aprobado y registrado. Ahora trabaja ' + S.ctx.agente.nombre + ' ' + S.ctx.agente.version + '.' : 'Cambio rechazado. Sigue el agente anterior.',
          etapas: [{ nombre: 'Solicitud', estado: 'ok' }, { nombre: 'Aprobación', estado: r.ok ? 'ok' : 'fallo' }, { nombre: 'Registro', estado: 'ok' }] };
      } else {
        S.ctx.agente.comportamiento = e.comportamiento;
        S.ultimo = await E.solicitar(S.ctx, e.peticion);
        S.ultimo.titulo = e.titulo;
      }
    } finally { S.ocupado = false; irAlFinal(); }
  }

  async function correrGuion() {
    if (S.ocupado) return;
    S.opts = { perfil: $('#o-perfil').value, modelo: $('#o-modelo').value, pp: $('#o-pp').checked, cm: $('#o-cm').checked };
    S.ocupado = true; pintarGuion(); ocultarMensajes();
    try {
      S.guionRes = await E.ejecutarGuion(S.ctx, E.GUION_EJEMPLO, { perfil: S.opts.perfil, modelo: S.opts.modelo, pasoProhibido: S.opts.pp, cambiarModelo: S.opts.cm ? 'p4' : null });
    } finally { S.ocupado = false; irAlFinal(); }
  }

  function mostrarVerif(r) {
    const v = $('#verif'); v.className = 'verif ' + (r.ok ? 'ok' : 'mal'); v.textContent = r.msg;
    if (!r.ok && r.indice) { S.sel = Math.min(r.indice, S.ctx.registro.lineas.length); pintarRegistro(); }
  }

  function alterar() {
    const L = S.ctx.registro.lineas;
    if (L.length < 3) { mostrarVerif({ ok: false, msg: 'Lanza antes alguna petición para tener algo que alterar.' }); return; }
    if (!S.copia) S.copia = clon(L);
    let k = -1;
    for (let i = L.length - 1; i >= 0; i--) { if (['aprobacion', 'decision_c1', 'verificacion_c2'].includes(L[i].tipo)) { k = i; break; } }
    if (k < 0) k = Math.floor(L.length / 2);
    const l = L[k], d = l.datos;
    if (l.tipo === 'aprobacion') d.decision = d.decision === 'aprobada' ? 'rechazada' : 'aprobada';
    else if (l.tipo === 'decision_c1') d.decision = d.decision === 'denegado' ? 'autorizado' : 'denegado';
    else if (l.tipo === 'verificacion_c2') d.ok = !d.ok;
    else d.nota = 'alterado';
    S.sel = k + 1; $('#b-deshacer').disabled = false; pintarRegistro();
    const v = $('#verif'); v.className = 'verif'; v.textContent = '';
    $('#ancla-txt').textContent = 'Se alteró el evento ' + l.seq + ' (' + l.tipo + '). Pulsa Verificar la cadena para ver si se detecta.';
  }

  function quitarUltima() {
    const L = S.ctx.registro.lineas;
    if (L.length < 3) return;
    if (!S.copia) S.copia = clon(L);
    L.pop(); S.sel = L.length; $('#b-deshacer').disabled = false; pintarRegistro();
    $('#ancla-txt').textContent = 'Se quitó la última línea. La cadena restante sigue siendo coherente: comprueba qué pasa con y sin ancla.';
  }

  function deshacer() {
    if (!S.copia) return;
    S.ctx.registro.lineas.splice(0, S.ctx.registro.lineas.length, ...S.copia);
    S.copia = null; $('#b-deshacer').disabled = true; ocultarMensajes(); irAlFinal();
  }

  function anclar() {
    const L = S.ctx.registro.lineas; if (!L.length) return;
    const u = L[L.length - 1]; S.ancla = { seq: u.seq, hash: u.hash }; pintarRegistro();
  }

  function reconstruir() {
    const r = $('#recon'); const grupos = E.reconstruir(S.ctx.registro.lineas);
    r.textContent = grupos.map((g) => g.id + '\n' + g.frases.map((f) => '  · ' + f).join('\n')).join('\n\n') || 'No hay eventos.';
    r.hidden = false;
  }

  async function copiar() {
    const t = S.ctx.registro.toJSONL(); const v = $('#verif');
    try { await navigator.clipboard.writeText(t); v.className = 'verif ok'; v.textContent = 'JSONL copiado al portapapeles. Se puede pegar en un archivo y verificar con el prototipo en Python.'; }
    catch (x) { v.className = 'verif mal'; v.textContent = 'El navegador no deja copiar desde aquí. Usa Descargar JSONL.'; }
  }

  function descargar() {
    const t = S.ctx.registro.toJSONL(); const v = $('#verif');
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([t], { type: 'application/x-ndjson' }));
      a.download = 'registro.jsonl'; document.body.appendChild(a); a.click(); a.remove();
      v.className = 'verif ok'; v.textContent = 'Se ha pedido la descarga de registro.jsonl. Si no aparece, usa Copiar JSONL.';
    } catch (x) { v.className = 'verif mal'; v.textContent = 'No se pudo descargar desde aquí. Usa Copiar JSONL.'; }
  }

  function reproducir() {
    if (S.play) { clearInterval(S.play); S.play = null; $('#r-play').textContent = '▶ Reproducir'; return; }
    const n = S.ctx.registro.lineas.length; if (!n) return;
    if (S.sel >= n) S.sel = 0;
    $('#r-play').textContent = '⏸ Pausar';
    S.play = setInterval(() => {
      if (S.sel >= S.ctx.registro.lineas.length) { clearInterval(S.play); S.play = null; $('#r-play').textContent = '▶ Reproducir'; return; }
      S.sel++; pintarRegistro();
    }, 450);
  }
  function parar() { if (S.play) { clearInterval(S.play); S.play = null; $('#r-play').textContent = '▶ Reproducir'; } }

  /* ---------- Política ---------- */
  function cargarPolitica(p) { $('#pol-txt').value = JSON.stringify(p, null, 2); }
  function aplicarPolitica() {
    const m = $('#pol-msg');
    try {
      const p = JSON.parse($('#pol-txt').value);
      const ok = Array.isArray(p.tareas_permitidas) && Array.isArray(p.entornos_permitidos) && Array.isArray(p.acciones_permitidas) &&
        Array.isArray(p.acciones_prohibidas) && typeof p.exige_aprobacion_humana === 'boolean' && p.guion && Array.isArray(p.guion.tipos_permitidos) &&
        Number.isInteger(p.guion.max_pasos) && Number.isInteger(p.guion.max_repreguntas) && Number.isInteger(p.nivel_autonomia);
      if (!ok) throw new Error('Faltan campos o tienen un tipo incorrecto. Compara con la política de ejemplo.');
      E.cambiarPolitica(S.ctx, p);
      m.className = 'msg bien'; m.textContent = 'Política aplicada y registrada.'; irAlFinal();
    } catch (x) { m.className = 'msg mal'; m.textContent = 'No se aplicó: ' + x.message; }
  }

  /* ---------- Eventos ---------- */
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-act],[data-tab],tr[data-i]'); if (!t) return;
    if (t.dataset.tab) {
      S.modo = t.dataset.tab;
      document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b === t));
      ['tarea', 'guion', 'info'].forEach((k) => { $('#tab-' + k).hidden = k !== S.modo; });
      return;
    }
    if (t.dataset.i) { parar(); S.sel = Number(t.dataset.i); pintarRegistro(); return; }
    const a = t.dataset.act;
    if (a === 'esc') correrEscenario(t.dataset.id);
    else if (a === 'guion') correrGuion();
    else if (a === 'aprobar') resolverAprob(true);
    else if (a === 'rechazar') resolverAprob(false);
  });

  $('#r-ini').onclick = () => { parar(); S.sel = S.ctx.registro.lineas.length ? 1 : 0; pintarRegistro(); };
  $('#r-ant').onclick = () => { parar(); S.sel--; pintarRegistro(); };
  $('#r-sig').onclick = () => { parar(); S.sel++; pintarRegistro(); };
  $('#r-fin').onclick = () => { parar(); S.sel = S.ctx.registro.lineas.length; pintarRegistro(); };
  $('#r-play').onclick = reproducir;
  $('#r-rango').oninput = (e) => { parar(); S.sel = Number(e.target.value); pintarRegistro(); };
  $('#b-verif').onclick = () => mostrarVerif(E.verificar(S.ctx.registro.lineas, S.ancla));
  $('#b-manip').onclick = alterar;
  $('#b-quitar').onclick = quitarUltima;
  $('#b-deshacer').onclick = deshacer;
  $('#b-ancla').onclick = anclar;
  $('#b-recon').onclick = reconstruir;
  $('#b-copiar').onclick = copiar;
  $('#b-desc').onclick = descargar;
  $('#b-reset').onclick = () => { parar(); if (S.pend) resolverAprob(false); iniciar(clon(E.POLITICA_DEFECTO)); cargarPolitica(S.ctx.politica); $('#pol-msg').textContent = ''; pintarTodo(); };
  $('#pol-aplicar').onclick = aplicarPolitica;
  $('#pol-restaurar').onclick = () => { cargarPolitica(E.POLITICA_DEFECTO); aplicarPolitica(); };

  iniciar(clon(E.POLITICA_DEFECTO));
  cargarPolitica(S.ctx.politica);
  pintarInfo();
  pintarTodo();
})();
