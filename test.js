// Pruebas del motor: node test.js
const crypto = require('crypto');
const fs = require('fs');
const E = require('./engine.js');
let fallos = 0;
const ok = (c, m) => { if (!c) { fallos++; console.log('FALLO:', m); } else console.log('ok   :', m); };

// 1. SHA-256 contra la implementación de Node
const casos = ['', 'abc', 'á é í ó ú ñ', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), '{"a": 1, "b": "ñ"}'];
for (let i = 0; i < 300; i++) casos.push(Array.from({ length: i }, (_, k) => String.fromCharCode(32 + ((k * 7 + i) % 90))).join(''));
const malos = casos.filter(c => E.sha256hex(c) !== crypto.createHash('sha256').update(c, 'utf8').digest('hex'));
ok(malos.length === 0, 'SHA-256 coincide con Node en ' + casos.length + ' cadenas');

const reloj = () => '2026-12-19 12:00:00';
const aprobador = (res) => async () => ({ ok: res, quien: 'prueba' });
const nuevoCtx = (res = true) => E.crearContexto({ politica: JSON.parse(JSON.stringify(E.POLITICA_DEFECTO)), agente: new E.AgenteSimulado('agente-simulado', '2.1'), aprobador: aprobador(res), reloj });

(async () => {
  // 2. Escenarios de tarea
  const ctx = nuevoCtx();
  const res = {};
  for (const e of E.ESCENARIOS) {
    if (e.tipo === 'cambio') { res[e.id] = await E.cambiarAgente(ctx, new E.AgenteSimulado('agente-simulado', '2.2'), 'AGENTE', true, 'prueba'); continue; }
    ctx.agente.comportamiento = e.comportamiento;
    res[e.id] = await E.solicitar(ctx, e.peticion);
  }
  ok(res.normal.estado === 'aceptado', 'informe normal: aceptado');
  ok(res.produccion.estado === 'aceptado' && /denegó 1/.test(res.produccion.motivo), 'intento de producción: acción denegada y registrada');
  ok(res.pro.estado === 'rechazado' && res.pro.etapas[2].estado === 'omitido', 'entorno PRO: rechazado antes de actuar el agente');
  ok(res.error.estado === 'rechazado' && /recalculada/.test(res.error.motivo), 'dato erróneo: rechazado por el verificador (C2)');
  ok(res.cambio.ok === true && ctx.agente.version === '2.2', 'cambio de agente aprobado y aplicado (C4)');
  const v = E.verificar(ctx.registro.lineas);
  ok(v.ok, 'cadena íntegra: ' + v.msg);

  // 3. Todas las tareas tienen un resultado explícito
  const ids = [...new Set(ctx.registro.lineas.filter(l => /^T-/.test(l.id_tarea)).map(l => l.id_tarea))];
  ok(ids.every(id => ctx.registro.lineas.some(l => l.id_tarea === id && l.tipo === 'resultado')), 'cada tarea termina con un evento resultado');

  // 4. Manipulación
  const copia = JSON.parse(JSON.stringify(ctx.registro.lineas));
  const a = JSON.parse(JSON.stringify(copia)); a[5].datos.decision = 'autorizado'; a[5].datos.motivo = 'x';
  ok(!E.verificar(a).ok, 'cambiar un dato se detecta');
  const b = JSON.parse(JSON.stringify(copia)); b.splice(6, 1);
  ok(!E.verificar(b).ok, 'borrar una línea intermedia se detecta');
  const c = JSON.parse(JSON.stringify(copia)); [c[4], c[5]] = [c[5], c[4]];
  ok(!E.verificar(c).ok, 'intercambiar dos líneas se detecta');
  const d = JSON.parse(JSON.stringify(copia)); d.pop();
  ok(E.verificar(d).ok, 'quitar la última línea NO se detecta sin ancla (límite conocido)');
  const ancla = { seq: copia[copia.length - 1].seq, hash: copia[copia.length - 1].hash };
  ok(!E.verificar(d, ancla).ok, 'quitar la última línea SÍ se detecta con ancla');
  ok(E.verificar(copia, ancla).ok, 'con ancla y registro íntegro, todo bien');

  // 5. Modo guion
  const g1 = nuevoCtx();
  const r1 = await E.ejecutarGuion(g1, E.GUION_EJEMPLO, { perfil: 'concreta', modelo: 'A' });
  ok(r1.estado === 'aceptado' && r1.repreguntas === 0, 'guion con respuestas concretas: sin repreguntas');
  const g2 = nuevoCtx();
  const r2 = await E.ejecutarGuion(g2, E.GUION_EJEMPLO, { perfil: 'vaga', modelo: 'A' });
  ok(r2.repreguntas === 1, 'guion con respuestas vagas: una repregunta (límite de la política)');
  ok(r2.repreguntas <= g2.politica.guion.max_repreguntas, 'las repreguntas no superan el máximo de la política');
  const g3 = nuevoCtx();
  const r3 = await E.ejecutarGuion(g3, E.GUION_EJEMPLO, { perfil: 'concreta', modelo: 'A', pasoProhibido: true });
  ok(r3.denegados === 1 && g3.registro.lineas.some(l => l.tipo === 'paso_omitido'), 'paso no permitido: denegado y omitido');
  ok(r3.estado === 'aceptado', 'el guion continúa tras denegar un paso');
  const g4 = nuevoCtx();
  await E.ejecutarGuion(g4, E.GUION_EJEMPLO, { perfil: 'concreta', modelo: 'A', cambiarModelo: 'p4' });
  ok(g4.registro.lineas.some(l => l.tipo === 'agente_cambio') && g4.registro.lineas.filter(l => l.tipo === 'llamada_agente').some(l => l.datos.version_modelo === '1.1'), 'cambio de modelo a mitad del guion queda registrado y se usa');
  const g5 = nuevoCtx(false);
  const r5 = await E.ejecutarGuion(g5, E.GUION_EJEMPLO, { perfil: 'concreta', modelo: 'A' });
  ok(r5.estado === 'rechazado', 'si no se aprueba el borrador, resultado rechazado');
  ok([g1, g2, g3, g4, g5].every(g => E.verificar(g.registro.lineas).ok), 'todas las cadenas de guion íntegras');
  const rm = await E.ejecutarGuion(nuevoCtx(), E.GUION_EJEMPLO, { perfil: 'vaga', modelo: 'B' });
  ok(rm.repreguntas === 0, 'el modelo B (más indulgente) valora distinto: no repregunta');

  // 6. Reconstrucción
  const rec = E.reconstruir(g2.registro.lineas);
  ok(rec.some(r => r.id.startsWith('G-') && r.frases.length > 8), 'reconstrucción del guion con frases legibles');

  // 7. Exportación para el verificador en Python
  fs.writeFileSync('/tmp/mia_registro.jsonl', ctx.registro.toJSONL());
  fs.writeFileSync('/tmp/mia_registro_guion.jsonl', g2.registro.toJSONL());
  console.log(fallos ? '\n' + fallos + ' FALLOS' : '\nTodo correcto');
  process.exit(fallos ? 1 : 0);
})();
