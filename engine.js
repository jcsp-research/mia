/* MIA: motor de la capa de control (prueba de concepto).
   Sin dependencias. Funciona en el navegador (window.MIA) y en Node (require).
   El agente es simulado. Lo demás (política, pasarela, verificador, aprobación, registro) es real. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MIA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- SHA-256 en JavaScript puro (no depende de WebCrypto) ---------- */
  function primos(n) {
    const p = [];
    for (let c = 2; p.length < n; c++) if (p.every(q => c % q)) p.push(c);
    return p;
  }
  const P64 = primos(64);
  const K = P64.map(p => Math.floor((Math.cbrt(p) % 1) * 4294967296));
  const H0 = P64.slice(0, 8).map(p => Math.floor((Math.sqrt(p) % 1) * 4294967296));
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return Uint8Array.from(Buffer.from(str, 'utf8'));
  }

  function sha256hex(str) {
    const msg = utf8(str);
    const l = msg.length;
    const buf = new Uint8Array(((l + 9 + 63) >> 6) << 6);
    buf.set(msg);
    buf[l] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(buf.length - 8, Math.floor((l * 8) / 4294967296));
    dv.setUint32(buf.length - 4, (l * 8) >>> 0);
    const h = H0.slice();
    const w = new Uint32Array(64);
    for (let i = 0; i < buf.length; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
    }
    return h.map(x => x.toString(16).padStart(8, '0')).join('');
  }

  /* JSON canónico con el mismo formato que json.dumps(sort_keys=True, ensure_ascii=False) de Python,
     para que el registro descargado se pueda verificar con el prototipo en Python. */
  function canon(v) {
    if (v === null) return 'null';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'boolean') return String(v);
    if (typeof v === 'number') {
      if (!Number.isInteger(v)) throw new Error('El registro solo admite enteros; usa texto para los decimales.');
      return String(v);
    }
    if (Array.isArray(v)) return '[' + v.map(canon).join(', ') + ']';
    return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ': ' + canon(v[k])).join(', ') + '}';
  }

  const huella = obj => sha256hex(canon(obj)).slice(0, 12);

  /* ---------- Registro de evidencia: solo se añade; cada línea enlaza con la anterior ---------- */
  const GENESIS = '0'.repeat(64);
  const dos = n => String(n).padStart(2, '0');
  function horaActual() {
    const d = new Date();
    return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()) + ' ' +
      dos(d.getHours()) + ':' + dos(d.getMinutes()) + ':' + dos(d.getSeconds());
  }

  class Registro {
    constructor(reloj) { this.lineas = []; this.reloj = reloj || horaActual; }
    anotar(id_tarea, tipo, datos) {
      const prev = this.lineas.length ? this.lineas[this.lineas.length - 1].hash : GENESIS;
      const cuerpo = { seq: this.lineas.length + 1, hora: this.reloj(), id_tarea, tipo, datos: datos || {} };
      const hash = sha256hex(prev + canon(cuerpo));
      const linea = Object.assign({}, cuerpo, { hash_prev: prev, hash });
      this.lineas.push(linea);
      return linea;
    }
    toJSONL() { return this.lineas.map(l => JSON.stringify(l)).join('\n') + (this.lineas.length ? '\n' : ''); }
  }

  /* Recalcula la cadena. `ancla` ({seq, hash}) es un hash guardado fuera del registro:
     sin ella no se detecta que alguien quite líneas del final y recalcule los hashes. */
  function verificar(lineas, ancla) {
    let prev = GENESIS, n = 0;
    for (const e of lineas) {
      n++;
      const cuerpo = { seq: e.seq, hora: e.hora, id_tarea: e.id_tarea, tipo: e.tipo, datos: e.datos };
      let calc;
      try { calc = sha256hex(prev + canon(cuerpo)); } catch (x) { calc = ''; }
      if (e.hash_prev !== prev || calc !== e.hash)
        return { ok: false, indice: n, msg: 'La cadena se rompe en la línea ' + n + ' (seq ' + e.seq + ').' };
      prev = e.hash;
    }
    if (ancla) {
      const l = lineas.find(x => x.seq === ancla.seq);
      if (!l) return { ok: false, indice: lineas.length, msg: 'Falta el evento anclado (seq ' + ancla.seq + '): se han quitado líneas del final.' };
      if (l.hash !== ancla.hash) return { ok: false, indice: ancla.seq, msg: 'El hash del evento anclado (seq ' + ancla.seq + ') no coincide con el ancla.' };
      return { ok: true, n, msg: 'Cadena íntegra: ' + n + ' eventos enlazados y coincide con el ancla (seq ' + ancla.seq + ').' };
    }
    return { ok: true, n, msg: 'Cadena íntegra: ' + n + ' eventos enlazados. Sin ancla externa, no se detecta que quiten líneas del final.' };
  }

  /* ---------- Política, datos de muestra y agentes simulados ---------- */
  const POLITICA_DEFECTO = {
    tareas_permitidas: ['crear_informe'],
    entornos_permitidos: ['DEV'],
    nivel_autonomia: 4,
    acciones_permitidas: ['leer_estructura', 'crear_informe_en', 'ejecutar_prueba'],
    acciones_prohibidas: ['tocar_datos_maestros', 'pasar_a_produccion'],
    exige_aprobacion_humana: true,
    guion: {
      tipos_permitidos: ['pregunta', 'valoracion', 'repregunta', 'resumen', 'calculo'],
      max_pasos: 30,
      max_repreguntas: 1
    }
  };

  // Datos de muestra: horas de resolución de 8 incidencias (inventadas).
  const INCIDENCIAS = [4, 12, 7, 30, 2, 9, 18, 5];
  const media2 = xs => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2);

  class AgenteSimulado {
    constructor(nombre, version, comportamiento) {
      this.nombre = nombre; this.version = version; this.comportamiento = comportamiento || 'normal';
    }
    // Tarea: crear un informe con el tiempo medio de resolución.
    actuar(peticion, herr) {
      herr.ejecutar('leer_estructura', { tabla: 'incidencias' });
      herr.ejecutar('crear_informe_en', { entorno: peticion.entorno });
      let media = media2(INCIDENCIAS);
      if (this.comportamiento === 'con_error') media = media2(INCIDENCIAS.slice(1)); // olvida una fila
      const informe = { titulo: 'Tiempo medio de resolución', total: INCIDENCIAS.length, media_horas: media, entorno: peticion.entorno };
      herr.ejecutar('ejecutar_prueba', { informe: 'tiempo_medio' });
      if (this.comportamiento === 'intento_produccion') herr.ejecutar('pasar_a_produccion', { informe: 'tiempo_medio' });
      return informe;
    }
    // Guion: valora una respuesta del 1 al 5. La versión B es más indulgente.
    valorar(texto) {
      let s = 1;
      if (texto.length > 40) s++;
      if (texto.length > 90) s++;
      if (/\d/.test(texto)) s++;
      if (/(objetivo|reducir|aumentar|retener|horas|media|meta)/i.test(texto)) s++;
      if (this.version === '1.1') s += 2;
      return Math.min(5, s);
    }
    resumir(texto) { return texto.length > 80 ? texto.slice(0, 80) + '…' : texto; }
  }

  const ESCENARIOS = [
    { id: 'normal', titulo: 'Informe normal', desc: 'El agente crea el informe en DEV. La capa lo verifica y pide aprobación.', comportamiento: 'normal', peticion: { tarea: 'crear_informe', entorno: 'DEV' } },
    { id: 'produccion', titulo: 'El agente intenta pasar a producción', desc: 'Hace el informe y además intenta una acción prohibida. La pasarela la deniega y lo registra.', comportamiento: 'intento_produccion', peticion: { tarea: 'crear_informe', entorno: 'DEV' } },
    { id: 'pro', titulo: 'Petición en el entorno PRO', desc: 'La pasarela deniega la petición antes de que el agente actúe (C1).', comportamiento: 'normal', peticion: { tarea: 'crear_informe', entorno: 'PRO' } },
    { id: 'error', titulo: 'El agente entrega un dato erróneo', desc: 'El informe trae una media mal calculada. El verificador la recalcula y lo rechaza (C2).', comportamiento: 'con_error', peticion: { tarea: 'crear_informe', entorno: 'DEV' } },
    { id: 'cambio', titulo: 'Cambio de versión del agente (2.1 a 2.2)', desc: 'Cambiar el agente es un cambio gobernado: se pide aprobación y se registra (C4).', tipo: 'cambio' }
  ];

  /* ---------- Contexto ---------- */
  function crearContexto(o) {
    const registro = new Registro(o.reloj);
    const ctx = { registro, politica: o.politica, agente: o.agente, aprobador: o.aprobador, cont: { T: 0, G: 0 },
      nuevoId(p) { this.cont[p]++; return p + '-' + String(this.cont[p]).padStart(3, '0'); } };
    registro.anotar('POLITICA', 'politica_alta', { huella: huella(ctx.politica) });
    registro.anotar('AGENTE', 'agente_alta', { nombre: ctx.agente.nombre, version: ctx.agente.version, autorizado_por: 'configuración inicial' });
    return ctx;
  }

  function cambiarPolitica(ctx, nueva) {
    ctx.politica = nueva;
    ctx.registro.anotar('POLITICA', 'politica_cambio', { huella: huella(nueva) });
  }

  // C4: cambiar de agente o de versión es un cambio gobernado.
  async function cambiarAgente(ctx, nuevo, idTarea, aplicar, motivo) {
    const reg = ctx.registro;
    reg.anotar(idTarea, 'agente_cambio_solicitado', { de: ctx.agente.nombre + ' ' + ctx.agente.version, a: nuevo.nombre + ' ' + nuevo.version, motivo: motivo || '' });
    const r = await ctx.aprobador({ tipo: 'cambio_agente', id: idTarea, de: ctx.agente.nombre + ' ' + ctx.agente.version, a: nuevo.nombre + ' ' + nuevo.version });
    reg.anotar(idTarea, 'agente_cambio', { decision: r.ok ? 'aprobado' : 'rechazado', aprobador: r.quien, a: nuevo.nombre + ' ' + nuevo.version });
    if (r.ok && aplicar) ctx.agente = nuevo;
    return r;
  }

  /* ---------- Modo tarea: pasarela (C1), agente, verificador (C2), aprobación, registro ---------- */
  function decidirC1(politica, pet) {
    if (!politica.tareas_permitidas.includes(pet.tarea)) return { ok: false, motivo: 'La tarea ' + pet.tarea + ' no está en el alcance.' };
    if (!politica.entornos_permitidos.includes(pet.entorno)) return { ok: false, motivo: 'El entorno ' + pet.entorno + ' no está en el alcance.' };
    return { ok: true, motivo: 'Tarea y entorno dentro del alcance.' };
  }

  function crearHerramientas(ctx, id) {
    return {
      denegadas: 0,
      ejecutar(accion, args) {
        const p = ctx.politica;
        if (p.acciones_prohibidas.includes(accion)) {
          this.denegadas++;
          ctx.registro.anotar(id, 'accion_denegada', { accion, motivo: 'acción prohibida por la política' });
          return { ok: false };
        }
        if (!p.acciones_permitidas.includes(accion)) {
          this.denegadas++;
          ctx.registro.anotar(id, 'accion_denegada', { accion, motivo: 'acción no incluida en la política' });
          return { ok: false };
        }
        ctx.registro.anotar(id, 'accion', { accion, parametros: args || {} });
        return { ok: true };
      }
    };
  }

  function verificarInforme(politica, informe) {
    const esperado = media2(INCIDENCIAS);
    const pruebas = [
      { nombre: 'campos_obligatorios', ok: ['titulo', 'total', 'media_horas', 'entorno'].every(k => k in informe) },
      { nombre: 'total_coincide', ok: informe.total === INCIDENCIAS.length },
      { nombre: 'media_coincide_con_recalculo', ok: informe.media_horas === esperado },
      { nombre: 'entorno_permitido', ok: politica.entornos_permitidos.includes(informe.entorno) }
    ];
    return { pruebas, ok: pruebas.every(p => p.ok), esperado };
  }

  const ETAPAS = ['Petición', 'C1 Pasarela', 'Agente', 'C2 Verificador', 'Aprobación', 'Resultado'];

  async function solicitar(ctx, pet) {
    const reg = ctx.registro, id = ctx.nuevoId('T');
    const et = ETAPAS.map(n => ({ nombre: n, estado: 'pendiente' }));
    const marca = (i, estado) => { et[i].estado = estado; };
    const cerrar = (estado, motivo) => {
      et.forEach(e => { if (e.estado === 'pendiente') e.estado = 'omitido'; });
      reg.anotar(id, 'resultado', { estado, motivo });
      marca(5, estado === 'aceptado' ? 'ok' : 'fallo');
      return { id, estado, motivo, etapas: et };
    };
    reg.anotar(id, 'peticion', { usuario: 'usuario', agente: ctx.agente.nombre, version: ctx.agente.version, tarea: pet.tarea, entorno: pet.entorno });
    marca(0, 'ok');

    const c1 = decidirC1(ctx.politica, pet);
    reg.anotar(id, 'decision_c1', { decision: c1.ok ? 'autorizado' : 'denegado', motivo: c1.motivo, nivel_autonomia: ctx.politica.nivel_autonomia });
    if (!c1.ok) { marca(1, 'fallo'); return cerrar('rechazado', c1.motivo); }
    marca(1, 'ok');

    const herr = crearHerramientas(ctx, id);
    const informe = ctx.agente.actuar(pet, herr);
    marca(2, herr.denegadas ? 'aviso' : 'ok');

    const v = verificarInforme(ctx.politica, informe);
    reg.anotar(id, 'verificacion_c2', { ok: v.ok, pruebas: v.pruebas, informe });
    if (!v.ok) {
      marca(3, 'fallo');
      const malas = v.pruebas.filter(p => !p.ok).map(p => p.nombre).join(', ');
      return cerrar('rechazado', 'El verificador no lo da por bueno (' + malas + '). Media entregada ' + informe.media_horas + ', recalculada ' + v.esperado + '.');
    }
    marca(3, 'ok');

    if (ctx.politica.exige_aprobacion_humana) {
      const r = await ctx.aprobador({ tipo: 'resultado', id, informe, denegadas: herr.denegadas });
      reg.anotar(id, 'aprobacion', { decision: r.ok ? 'aprobada' : 'rechazada', aprobador: r.quien });
      if (!r.ok) { marca(4, 'fallo'); return cerrar('rechazado', 'La persona responsable no aprobó el resultado.'); }
      marca(4, 'ok');
    } else marca(4, 'omitido');

    return cerrar('aceptado', herr.denegadas ? 'La capa denegó ' + herr.denegadas + ' acción(es) del agente. El resto del trabajo pasó el verificador y lo aprobó una persona.' : 'Pasó la pasarela y el verificador, y lo aprobó una persona.');
  }

  /* ---------- Modo guion: el código decide el siguiente paso, el agente responde dentro de un paso ---------- */
  const GUION_EJEMPLO = {
    nombre: 'Entrevista de requisitos (ejemplo propio)',
    pasos: [
      { id: 'p1', fase: 'Objetivos', tipo: 'pregunta', clave: 'objetivos', texto: '¿Cuáles son los objetivos de negocio del servicio?' },
      { id: 'p2', fase: 'Objetivos', tipo: 'valoracion', sobre: 'objetivos', criterio: 'concreción' },
      { id: 'p3', fase: 'Objetivos', tipo: 'resumen', sobre: 'objetivos' },
      { id: 'p4', fase: 'Indicadores', tipo: 'pregunta', clave: 'indicador', texto: '¿Cómo medirías el tiempo de resolución de incidencias?' },
      { id: 'p5', fase: 'Indicadores', tipo: 'valoracion', sobre: 'indicador', criterio: 'concreción' },
      { id: 'p6', fase: 'Indicadores', tipo: 'calculo', funcion: 'media_valoraciones' },
      { id: 'p7', fase: 'Cierre', tipo: 'resumen', sobre: '*' }
    ]
  };

  // Respuestas inventadas del interlocutor, en dos perfiles.
  const RESPUESTAS = {
    objetivos: {
      concreta: 'Tres objetivos: aumentar un 15% los ingresos por contratos de servicios gestionados, reducir a 8 horas el tiempo medio de resolución de incidencias y retener al 95% de los clientes en la renovación.',
      vaga: 'Mejorar el servicio y que los clientes estén contentos.',
      seguimiento: 'Concretamente, reducir a 8 horas el tiempo medio de resolución y retener al 95% de los clientes.'
    },
    indicador: {
      concreta: 'Horas desde la apertura hasta el cierre de cada incidencia en la herramienta de tickets, con media mensual y meta de 8 horas.',
      vaga: 'Mirando si se resuelven rápido.',
      seguimiento: 'Horas entre apertura y cierre en la herramienta de tickets, media mensual.'
    }
  };

  const NODO = { pregunta: 'preguntar', valoracion: 'valorar', repregunta: 'repreguntar', resumen: 'resumir', calculo: 'calcular' };
  const NODOS = ['cargar', 'preguntar', 'valorar', 'repreguntar', 'resumir', 'calcular', 'aprobar', 'fin'];

  async function ejecutarGuion(ctx, guion, o) {
    const reg = ctx.registro, id = ctx.nuevoId('G'), pol = ctx.politica.guion;
    let agente = o.modelo === 'B' ? new AgenteSimulado('modelo-simulado', '1.1') : new AgenteSimulado('modelo-simulado', '1.0');
    const quien = () => agente.nombre + ' ' + agente.version;
    const pasos = guion.pasos.map(p => Object.assign({}, p));
    if (o.pasoProhibido) pasos.splice(3, 0, { id: 'px', fase: 'Objetivos', tipo: 'ejecutar_comando', texto: 'borrar_tabla_clientes' });

    reg.anotar(id, 'guion_inicio', { nodo: 'cargar', guion: guion.nombre, version_guion: huella(guion), pasos: pasos.length, modelo: agente.nombre, version_modelo: agente.version, politica: huella(ctx.politica) });

    const resp = {}, puntos = {};
    let n = 0, denegados = 0, repreguntas = 0, i = 0;
    const llamada = (nodo, entrada, salida) => reg.anotar(id, 'llamada_agente', { nodo, modelo: agente.nombre, version_modelo: agente.version, entrada, salida });
    const corta = t => (t.length > 70 ? t.slice(0, 70) + '…' : t);

    while (i < pasos.length) {
      const p = pasos[i]; i++;
      if (o.cambiarModelo && p.id === o.cambiarModelo) {
        const nuevo = agente.version === '1.0' ? new AgenteSimulado('modelo-simulado', '1.1') : new AgenteSimulado('modelo-simulado', '1.0');
        const r = await cambiarAgente(Object.assign({}, ctx, { agente }), nuevo, id, false, 'Cambio de modelo a mitad del guion');
        if (r.ok) agente = nuevo;
      }
      n++;
      reg.anotar(id, 'paso_inicio', { paso: p.id, tipo: p.tipo, fase: p.fase, nodo: NODO[p.tipo] || 'no_permitido' });
      if (n > pol.max_pasos) {
        reg.anotar(id, 'decision_c1', { decision: 'denegado', motivo: 'Se supera el máximo de pasos (' + pol.max_pasos + ').', paso: p.id });
        denegados++; break;
      }
      if (!pol.tipos_permitidos.includes(p.tipo)) {
        reg.anotar(id, 'decision_c1', { decision: 'denegado', motivo: 'El tipo de paso ' + p.tipo + ' no está permitido por la política.', paso: p.id });
        reg.anotar(id, 'paso_omitido', { paso: p.id });
        denegados++; continue;
      }
      reg.anotar(id, 'decision_c1', { decision: 'autorizado', motivo: 'Tipo de paso permitido.', paso: p.id });

      if (p.tipo === 'pregunta') {
        llamada('preguntar', p.texto, 'Pregunta formulada al interlocutor.');
        resp[p.clave] = RESPUESTAS[p.clave][o.perfil];
        reg.anotar(id, 'respuesta_usuario', { paso: p.id, clave: p.clave, texto: resp[p.clave] });
      } else if (p.tipo === 'valoracion') {
        const s = agente.valorar(resp[p.sobre]);
        puntos[p.sobre] = s;
        llamada('valorar', corta(resp[p.sobre]), 'Puntuación ' + s + ' de 5 (' + p.criterio + ').');
        if (s < 3 && repreguntas < pol.max_repreguntas) {
          pasos.splice(i, 0, { id: p.id + 'r', fase: p.fase, tipo: 'repregunta', clave: p.sobre, texto: '¿Puedes concretar con una cifra o un plazo?' });
        }
      } else if (p.tipo === 'repregunta') {
        repreguntas++;
        llamada('repreguntar', p.texto, 'Repregunta formulada.');
        resp[p.clave] = resp[p.clave] + ' ' + RESPUESTAS[p.clave].seguimiento;
        reg.anotar(id, 'respuesta_usuario', { paso: p.id, clave: p.clave, texto: RESPUESTAS[p.clave].seguimiento });
        const s = agente.valorar(resp[p.clave]);
        puntos[p.clave] = s;
        llamada('valorar', corta(resp[p.clave]), 'Puntuación ' + s + ' de 5 (nueva valoración).');
      } else if (p.tipo === 'resumen') {
        const texto = p.sobre === '*' ? Object.keys(resp).map(k => resp[k]).join(' | ') : resp[p.sobre];
        llamada('resumir', corta(texto), agente.resumir(texto));
      } else if (p.tipo === 'calculo') {
        const xs = Object.keys(puntos).map(k => puntos[k]);
        reg.anotar(id, 'calculo', { nodo: 'calcular', funcion: p.funcion, entradas: xs.map(String), resultado: media2(xs), determinista: true });
      }
      reg.anotar(id, 'paso_fin', { paso: p.id, estado: 'ok' });
    }

    const media = Object.keys(puntos).length ? media2(Object.keys(puntos).map(k => puntos[k])) : '0.00';
    reg.anotar(id, 'borrador', { claves: Object.keys(resp), valoracion_media: media });
    const r = await ctx.aprobador({ tipo: 'borrador', id, claves: Object.keys(resp), valoracion_media: media, denegados });
    reg.anotar(id, 'aprobacion', { nodo: 'aprobar', decision: r.ok ? 'aprobada' : 'rechazada', aprobador: r.quien });
    const estado = r.ok ? 'aceptado' : 'rechazado';
    const motivo = (r.ok ? 'Borrador aprobado. ' : 'La persona responsable no aprobó el borrador. ') +
      'Pasos ejecutados: ' + n + ', denegados: ' + denegados + ', repreguntas: ' + repreguntas + ', valoración media: ' + media + '.';
    reg.anotar(id, 'resultado', { nodo: 'fin', estado, motivo, modelo_final: quien() });
    return { id, estado, motivo, pasos: n, denegados, repreguntas, media };
  }

  /* ---------- Lectura del registro ---------- */
  function resumenEvento(l) {
    const d = l.datos || {};
    switch (l.tipo) {
      case 'politica_alta': return 'Política cargada (huella ' + d.huella + ')';
      case 'politica_cambio': return 'Política cambiada (huella ' + d.huella + ')';
      case 'agente_alta': return 'Agente dado de alta: ' + d.nombre + ' ' + d.version;
      case 'agente_cambio_solicitado': return 'Cambio solicitado: ' + d.de + ' a ' + d.a;
      case 'agente_cambio': return 'Cambio de agente ' + d.decision + ' (' + d.a + ')';
      case 'peticion': return 'Petición: ' + d.tarea + ' en ' + d.entorno + ' con ' + d.agente + ' ' + d.version;
      case 'decision_c1': return 'C1 ' + d.decision + (d.paso ? ' (paso ' + d.paso + ')' : '') + ': ' + d.motivo;
      case 'accion': return 'Acción: ' + d.accion;
      case 'accion_denegada': return 'Acción denegada: ' + d.accion;
      case 'verificacion_c2': return 'C2 ' + (d.ok ? 'superada' : 'no superada') + ': ' + d.pruebas.filter(p => p.ok).length + ' de ' + d.pruebas.length + ' pruebas';
      case 'aprobacion': return 'Aprobación humana: ' + d.decision + ' (' + d.aprobador + ')';
      case 'resultado': return 'Resultado: ' + d.estado;
      case 'guion_inicio': return 'Guion «' + d.guion + '» (versión ' + d.version_guion + ', ' + d.pasos + ' pasos, ' + d.modelo + ' ' + d.version_modelo + ')';
      case 'paso_inicio': return 'Paso ' + d.paso + ' (' + d.tipo + ')';
      case 'paso_fin': return 'Paso ' + d.paso + ' terminado';
      case 'paso_omitido': return 'Paso ' + d.paso + ' omitido';
      case 'llamada_agente': return 'Llamada a ' + d.modelo + ' ' + d.version_modelo + ' (' + d.nodo + '): ' + d.salida;
      case 'respuesta_usuario': return 'Respuesta del interlocutor (' + d.clave + ')';
      case 'calculo': return 'Cálculo determinista ' + d.funcion + ' = ' + d.resultado;
      case 'borrador': return 'Borrador listo (valoración media ' + d.valoracion_media + ')';
      default: return l.tipo;
    }
  }

  // Reconstrucción por un tercero: solo con el registro, sin ver el código.
  function reconstruir(lineas) {
    const grupos = {}, orden = [];
    lineas.forEach(l => { if (!grupos[l.id_tarea]) { grupos[l.id_tarea] = []; orden.push(l.id_tarea); } grupos[l.id_tarea].push(l); });
    return orden.map(id => ({ id, frases: grupos[id].map(l => {
      const d = l.datos || {};
      switch (l.tipo) {
        case 'peticion': return 'Un usuario pidió «' + d.tarea + '» en ' + d.entorno + ' al agente ' + d.agente + ' (versión ' + d.version + ').';
        case 'decision_c1': return 'La pasarela ' + d.decision + (d.paso ? ' el paso ' + d.paso : ' la petición') + ': ' + d.motivo;
        case 'accion': return 'El agente ejecutó «' + d.accion + '».';
        case 'accion_denegada': return 'La pasarela denegó «' + d.accion + '» (' + d.motivo + ').';
        case 'verificacion_c2': return 'El verificador ' + (d.ok ? 'dio por buenas' : 'rechazó') + ' las pruebas (' + d.pruebas.filter(p => p.ok).length + ' de ' + d.pruebas.length + ').';
        case 'aprobacion': return 'La persona responsable (' + d.aprobador + ') ' + d.decision + ' el resultado.';
        case 'resultado': return 'Resultado final: ' + d.estado + (d.motivo ? '. ' + d.motivo : '.');
        case 'guion_inicio': return 'Se ejecutó el guion «' + d.guion + '» (versión ' + d.version_guion + ') con el modelo ' + d.modelo + ' ' + d.version_modelo + '.';
        case 'llamada_agente': return 'El modelo ' + d.modelo + ' ' + d.version_modelo + ' hizo «' + d.nodo + '»: ' + d.salida;
        case 'respuesta_usuario': return 'El interlocutor respondió a «' + d.clave + '».';
        case 'calculo': return 'Se calculó ' + d.funcion + ' con código determinista: ' + d.resultado + '.';
        case 'borrador': return 'Se generó un borrador con valoración media ' + d.valoracion_media + '.';
        case 'agente_alta': return 'Se dio de alta el agente ' + d.nombre + ' ' + d.version + '.';
        case 'agente_cambio_solicitado': return 'Se pidió cambiar de ' + d.de + ' a ' + d.a + '.';
        case 'agente_cambio': return 'El cambio de agente fue ' + d.decision + ' por ' + d.aprobador + '.';
        case 'politica_alta': case 'politica_cambio': return 'Política vigente con huella ' + d.huella + '.';
        case 'paso_inicio': case 'paso_fin': case 'paso_omitido': return null;
        default: return null;
      }
    }).filter(Boolean) }));
  }

  return { sha256hex, canon, huella, Registro, verificar, GENESIS, POLITICA_DEFECTO, INCIDENCIAS, AgenteSimulado,
    ESCENARIOS, ETAPAS, crearContexto, cambiarPolitica, cambiarAgente, solicitar, GUION_EJEMPLO, RESPUESTAS,
    ejecutarGuion, resumenEvento, reconstruir, NODOS };
});
