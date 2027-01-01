// Solo pantallas. Los datos se piden siempre a Datos (datos.js).
const app = document.getElementById('app');
const botonVolver = document.getElementById('volver');
const historial = [];
let pestana = 'hoy';
let personasAbiertas = false;

const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const orden = { alta: 0, media: 1, baja: 2 };
const nombreEstado = {
  pendiente: '⬜ Sin hacer', por_aprobar: '⏳ Esperando aprobación',
  aprobada: '✅ Aprobada', rechazada: '❌ Rechazada',
  no_puedo: '✋ Avisó que no puede'
};

// ---------- Navegación ----------
async function mostrar() {
  botonVolver.hidden = historial.length < 2;
  try {
    await historial[historial.length - 1]();
  } catch (error) {
    console.error(error);
    const texto = error.message.startsWith('Código de familia')
      ? error.message : 'No pudimos cargar los datos. Recargá la página.';
    app.innerHTML = `<p class="tarjeta error">${esc(texto)}</p>`;
    if (error.message.startsWith('Código de familia')) pedirCodigo();
  }
}
// Cada pantalla se anota también en el historial del celu, así "atrás" vuelve una sola.
let alVolver = null;
function ir(pantalla) {
  historial.push(pantalla);
  if (historial.length > 1) history.pushState({ n: historial.length }, '');
  window.scrollTo(0, 0);
  return mostrar();
}
function reemplazar(pantalla) {
  historial[historial.length - 1] = pantalla;
  window.scrollTo(0, 0);
  return mostrar();
}
const volver = () => new Promise(listo => { alVolver = listo; history.back(); });
botonVolver.onclick = () => history.back();
history.replaceState({ n: 1 }, '');
addEventListener('popstate', async e => {
  const n = e.state?.n || 1;
  // "Adelante" (o restos de antes de recargar): no hay pantalla guardada.
  if (n > historial.length) return history.go(historial.length - n);
  historial.length = n;
  cerrarSorteo?.();
  await mostrar();
  alVolver?.();
  alVolver = null;
});

function dibujar(html) { app.innerHTML = html; }
function alTocar(selector, accion) {
  app.querySelectorAll(selector).forEach(el => {
    el.onclick = async () => {
      el.disabled = true;
      try {
        await accion(el.dataset.id, el);
      } catch (error) {
        console.error(error);
        alert('No se pudo completar. Revisá la conexión y probá de nuevo.');
      }
      el.disabled = false;
    };
  });
}
const botonGrande = (id, texto, clase = '') =>
  `<button class="grande ${clase}" data-id="${esc(id)}">${esc(texto)}</button>`;

const botonPersona = p =>
  `<button class="grande persona" data-id="${esc(p.id)}"><span class="avatar" aria-hidden="true">${esc(p.apodo.charAt(0).toUpperCase())}</span>${esc(p.apodo)}</button>`;

// ---------- Sorteo ----------
let sorteando = false;
let cerrarSorteo = null;
// Recuerda en este celu qué tareas ya se sortearon hoy.
function yaVistas(personaId) {
  try {
    const guardado = JSON.parse(localStorage.getItem(`sorteo-${personaId}`));
    return guardado?.fecha === Datos.hoy() ? guardado.ids : [];
  } catch { return []; }
}
function marcarVistas(personaId, ids) {
  try {
    localStorage.setItem(`sorteo-${personaId}`, JSON.stringify(
      { fecha: Datos.hoy(), ids: [...yaVistas(personaId), ...ids] }));
  } catch { /* sin memoria: se vuelve a mostrar la próxima vez */ }
}

let audio;
function sonar(frecuencia, dura = .05) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = frecuencia;
  g.gain.setValueAtTime(.08, t);
  g.gain.exponentialRampToValueAtTime(.001, t + dura);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + dura);
}

function sortear(ganadoras, todas) {
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const colores = ['#ffc93c', '#ff6b8b', '#4be0b0', '#8ec5ff', '#c9a6ff', '#ff9f5a'];
  const nombres = [...todas];
  while (nombres.length < 6) nombres.push(...todas);
  const n = nombres.length, porcion = 360 / n;
  const color = i => colores[i === n - 1 && i % 6 === 0 ? 3 : i % 6];
  const fondo = nombres.map((_, i) => `${color(i)} ${i * porcion}deg ${(i + 1) * porcion}deg`).join(',');
  const capa = document.createElement('div');
  capa.className = 'sorteo';
  capa.setAttribute('role', 'dialog');
  capa.setAttribute('aria-modal', 'true');
  capa.innerHTML = `<h2></h2><div class="ruleta"><b></b><div class="disco" style="background:conic-gradient(${fondo})">
    ${nombres.map((t, i) => `<span style="transform:rotate(${(i + .5) * porcion - 90}deg)">${esc(t.length > 13 ? t.slice(0, 12) + '…' : t)}</span>`).join('')}
    </div></div><p class="premio" aria-live="assertive"></p>
    <button class="grande principal seguir"></button><button class="saltar">Saltar sorteo</button>`;
  document.body.append(capa);
  const [titulo, ruleta, premio, boton, saltar] = capa.children;
  const disco = ruleta.lastElementChild;
  let i = 0, giro = 0, reloj, tictac;

  return new Promise(listo => {
    const cerrar = () => { clearTimeout(reloj); clearInterval(tictac); capa.remove(); cerrarSorteo = null; listo(); };
    cerrarSorteo = cerrar;
    const preparar = () => {
      titulo.textContent = i ? '¡Va otra!' : '¿Qué te va a tocar?';
      premio.textContent = '';
      boton.textContent = '🎯 ¡Girar!';
      boton.disabled = false;
      boton.onclick = girar;
      boton.focus();
    };
    const girar = () => {
      try { audio ||= new AudioContext(); audio.resume(); } catch { /* sin sonido */ }
      boton.disabled = true;
      titulo.textContent = 'Girando… 🤞';
      const meta = 360 - (nombres.indexOf(ganadoras[i]) + .5) * porcion;
      giro += 360 * 5 + (meta - giro % 360 + 360) % 360;
      disco.style.transform = `rotate(${giro}deg)`;
      let paso = 0, espera = 0;
      tictac = setInterval(() => {
        if (++espera < 1 + paso / 8) return;
        espera = 0; paso++; sonar(700);
      }, 70);
      reloj = setTimeout(premiar, quieto ? 0 : 4200);
    };
    const premiar = () => {
      clearInterval(tictac);
      [523, 659, 784].forEach((f, k) => setTimeout(() => sonar(f, .25), k * 120));
      navigator.vibrate?.([80, 40, 160]);
      titulo.textContent = '¡Te tocó! 🎉';
      premio.textContent = ganadoras[i];
      boton.disabled = false;
      boton.textContent = i < ganadoras.length - 1 ? 'Sortear la siguiente' : 'Ver mis tareas';
      boton.onclick = () => (++i < ganadoras.length ? preparar() : cerrar());
      for (let k = 0; k < 60; k++) {
        const p = document.createElement('i');
        p.className = 'papelito';
        p.style.cssText = `left:${Math.random() * 100}%;background:${colores[k % 6]};animation-delay:${Math.random() * .6}s`;
        capa.append(p);
        setTimeout(() => p.remove(), 3000);
      }
    };
    saltar.onclick = cerrar;
    preparar();
  });
}

// ---------- Inicio e hijos ----------
function inicio() {
  dibujar(`<h1>¿Quién sos?</h1>
    ${botonGrande('hijo', '🧒 Hijo/a', 'principal')}
    ${botonGrande('adulto', '🧑 Mamá/Papá')}
    <section id="notas"></section>`);
  alTocar('.grande', rol => ir(rol === 'hijo' ? elegirHijo : pedirPin));
  verNotas(app.querySelector('#notas'));
  if (instalador) {
    app.insertAdjacentHTML('beforeend', '<button id="instalar" class="grande">📲 Instalar la app</button>');
    app.querySelector('#instalar').onclick = async e => {
      e.target.remove();
      await instalador.prompt();
      instalador = null;
    };
  }
}

// ---------- Notas (las puede cambiar cualquiera) ----------
const escribirNota = (id = '', actual = '') => ir(() => pedirTexto(
  id ? 'Editar nota' : 'Nueva nota', 'Ej: Soy Sofi y me fui a lo de la abuela', actual, 140,
  texto => Datos.guardarNota(id, texto)));

async function verNotas(caja) {
  let notas;
  try { notas = await Datos.notas(); } catch (error) {
    console.error(error);
    caja.innerHTML = '<p>No se pudieron cargar las notas.</p>';
    return;
  }
  if (!caja.isConnected) return;
  caja.innerHTML = `<h2>📝 Notas</h2>${notas.map(n => `<article class="tarjeta"><p>${esc(n.texto)}</p>
    <div class="fila"><button class="editar-nota" data-id="${esc(n.id)}">✏️ Editar</button>
    <button class="no borrar-nota" data-id="${esc(n.id)}">🗑️ Borrar</button></div></article>`).join('') || '<p>No hay notas.</p>'}
    <button id="nueva-nota" class="grande">+ Dejar una nota</button>`;
  alTocar('#nueva-nota', () => escribirNota());
  alTocar('.editar-nota', id => escribirNota(id, notas.find(n => n.id === id).texto));
  alTocar('.borrar-nota', async id => {
    if (!confirm('¿Borrar esta nota?')) return;
    await Datos.borrarNota(id);
    await mostrar();
  });
}

// Formulario de un solo texto (nombre o nota).
function pedirTexto(titulo, etiqueta, actual, largo, guardar) {
  dibujar(`<h1>${titulo}</h1>
    <form><label>${etiqueta}<input name="texto" maxlength="${largo}" autocomplete="off" value="${esc(actual)}" required></label>
    <p class="error" role="alert"></p>
    <button class="grande principal">Guardar</button></form>`);
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const texto = e.target.elements.texto.value.trim();
    const aviso = app.querySelector('.error');
    if (!texto) { aviso.textContent = 'Escribí algo.'; return; }
    e.submitter.disabled = true;
    try {
      await guardar(texto);
      await volver();
    } catch (error) {
      console.error(error);
      aviso.textContent = 'No se pudo guardar. Revisá la conexión y probá de nuevo.';
      e.submitter.disabled = false;
    }
  };
}

async function elegirHijo() {
  const hijos = await Datos.nombres('hijo');
  dibujar(`<h1>Elegí tu nombre</h1>${hijos.map(botonPersona).join('')}`);
  alTocar('.grande', id => ir(() => misTareas(id)));
}

function listaDeHoy(personaId, { tareas, asignaciones, descansos }) {
  const descansa = descansos.some(x => x.personaId === personaId && x.fecha === Datos.hoy());
  const urgente = asignaciones.some(a => a.personaId === personaId && a.fecha === Datos.hoy() &&
    (a.forzada || a.especial));
  const aviso = !descansa ? '' : urgente ? '<h2>Hoy descansabas, pero hay algo para vos.</h2>'
    : '<h2>😴 Hoy descansás. ¡Disfrutalo!</h2>';
  const mias = asignaciones
    .filter(a => a.personaId === personaId && a.fecha === Datos.hoy() &&
      (!descansa || a.forzada || a.especial || ['rechazada', 'no_puedo'].includes(a.estado)))
    .map(a => ({ ...a, tarea: tareas.find(t => t.id === a.tareaId) }))
    .sort((a, b) => orden[a.tarea.prioridad] - orden[b.tarea.prioridad]);
  if (!mias.length) return aviso || '<p>Hoy no tenés tareas. 🎉</p>';
  const listas = mias.filter(a => a.estado === 'aprobada').length;
  const avance = `<p>${listas} de ${mias.length} listas</p>
    <div class="avance" aria-hidden="true"><i style="width:${listas / mias.length * 100}%"></i></div>`;
  return aviso + avance + mias.map(a => `<article class="tarjeta ${a.tarea.prioridad}">
    <h3>${esc(a.tarea.nombre)}</h3>
    <p><span class="chip">Prioridad ${a.tarea.prioridad}</span> ${nombreEstado[a.estado]}</p>
    ${['pendiente', 'rechazada'].includes(a.estado)
      ? `<button class="principal hecha" data-id="${a.id}">Ya la hice</button>
        ${a.respuesta === 'no' ? '<p class="error">No aceptaron tu pedido: te sigue tocando.</p>'
          : `<button class="no nopuedo" data-id="${a.id}">No puedo</button>`}` : ''}
  </article>`).join('');
}

function activarHechas() {
  alTocar('.nopuedo', id => ir(() => pedirMotivo(id)));
  alTocar('.hecha', async id => {
    await Datos.cambiarEstado(id, 'por_aprobar');
    await mostrar();
  });
}

function pedirMotivo(id) {
  dibujar(`<h1>¿Por qué no podés?</h1>
    <form><label>Contá el motivo<input name="motivo" maxlength="140" autocomplete="off" required></label>
    <p class="error" role="alert"></p>
    <button class="grande no">Enviar pedido</button></form>`);
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const motivo = e.target.motivo.value.trim();
    const aviso = app.querySelector('.error');
    if (!motivo) { aviso.textContent = 'Escribí el motivo.'; return; }
    e.submitter.disabled = true;
    try {
      await Datos.noPuedo(id, motivo);
      await volver();
    } catch (error) {
      console.error(error);
      aviso.textContent = 'No se pudo enviar. Revisá la conexión y probá de nuevo.';
      e.submitter.disabled = false;
    }
  };
}

async function misTareas(personaId) {
  const pantalla = historial[historial.length - 1];
  if (!app.querySelector(`[data-hijo="${personaId}"]`)) {
    dibujar('<p class="tarjeta cargando"><span>🎡</span> Preparando tu ruleta…</p>');
  }
  const datos = await Datos.repartirHoy();
  if (historial[historial.length - 1] !== pantalla) return; // ya se fue
  const { personas, tareas, asignaciones, descansos } = datos;
  const yo = personas.find(h => h.id === personaId);

  const vistas = yaVistas(personaId);
  const nuevas = asignaciones.filter(a => a.personaId === personaId && a.fecha === Datos.hoy() &&
    a.estado === 'pendiente' && !vistas.includes(a.id));
  const descansa = descansos.some(x => x.personaId === personaId && x.fecha === Datos.hoy());
  if (!sorteando && nuevas.length && (!descansa || nuevas.some(a => a.forzada || a.especial))) {
    const nombre = id => tareas.find(t => t.id === id).nombre;
    sorteando = true;
    try {
      await sortear(nuevas.map(a => nombre(a.tareaId)), tareas.map(t => t.nombre));
      if (historial[historial.length - 1] === pantalla) marcarVistas(personaId, nuevas.map(a => a.id));
    } finally { sorteando = false; }
  }
  if (historial[historial.length - 1] !== pantalla) return; // tocó atrás en el sorteo
  dibujar(`<div data-hijo="${esc(personaId)}"><h1>Hola, ${esc(yo.apodo)}</h1>${listaDeHoy(personaId, datos)}
    <button id="nombre" class="grande">✏️ Cambiar mi nombre</button></div>`);
  activarHechas();
  alTocar('#nombre', () => ir(() => pedirTexto('Cambiar mi nombre', 'Mi nombre', yo.apodo, 40,
    texto => Datos.cambiarApodo(personaId, texto))));
}

// ---------- Ingreso de Mamá/Papá ----------
function pedirPin() {
  dibujar(`<h1>Poné el PIN</h1>
    <form><label>PIN
      <input name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>
    </label>
    <p class="error" role="alert"></p>
    <button class="grande principal">Entrar</button></form>`);
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    if (await Datos.validarPin(e.target.pin.value)) return reemplazar(faltaAlguien);
    app.querySelector('.error').textContent = 'PIN incorrecto. Probá de nuevo.';
    e.target.reset();
  };
}

function faltaAlguien() {
  dibujar(`<h1>¿Falta alguien en casa?</h1>
    ${botonGrande('no', 'No, estamos todos', 'principal')}
    ${botonGrande('si', 'Sí, falta alguien')}`);
  alTocar('.grande', async respuesta => {
    if (respuesta === 'si') return ir(quienesFaltan);
    await entrarAlPanel([]);
  });
}

async function quienesFaltan() {
  const personas = (await Datos.personas()).filter(p => p.rol === 'hijo');
  dibujar(`<h1>¿Quiénes faltan?</h1><form>
    ${personas.map(p => `<label class="tarjeta"><input type="checkbox" value="${p.id}"
      ${p.presente ? '' : 'checked'}>${esc(p.apodo)}</label>`).join('')}
    <button class="grande principal">Listo</button></form>`);
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const ausentes = [...app.querySelectorAll('input:checked')].map(i => i.value);
    await entrarAlPanel(ausentes, true);
  };
}

async function entrarAlPanel(ausentes, hayQueVolver) {
  await Datos.guardarPresentes(ausentes);
  await Datos.repartirHoy();
  if (hayQueVolver) await volver();
  await reemplazar(panel);
}

// ---------- Panel ----------
async function panel() {
  const secciones = {
    hoy: ['Hoy', verHoy], aprobar: ['Aprobar', verAprobar], resumen: ['Resumen', verResumen]
  };
  const [personas, tareas, asignaciones] =
    await Promise.all([Datos.personas(), Datos.tareas(), Datos.asignaciones()]);
  const datos = { personas, tareas, asignaciones };

  dibujar(`<h1>Panel</h1>
    <nav class="pestanas">${Object.entries(secciones).map(([k, [texto]]) =>
      `<button class="pestana ${k === pestana ? 'activo' : ''}" data-id="${k}">${texto}</button>`
    ).join('')}</nav>
    <button id="editar" class="grande principal gigante">➕ Agregar o cambiar</button>
    <button id="dar" class="grande">🎯 Dar una tarea a un hijo</button>
    <section id="seccion"></section>`);

  await secciones[pestana][1](datos, document.getElementById('seccion'));
  alTocar('.pestana', id => { pestana = id; return mostrar(); });
  alTocar('#editar', () => ir(pantallaEditar));
  alTocar('#dar', () => ir(darTarea));
}

async function verHoy({ personas, tareas, asignaciones }, caja) {
  const hoy = Datos.hoy();
  const deHoy = asignaciones.filter(a => a.fecha === hoy);
  const tarea = a => tareas.find(t => t.id === a.tareaId);
  const tarjetas = await Promise.all(personas.filter(p => p.rol === 'hijo').map(async p => {
    const lineas = deHoy.filter(a => a.personaId === p.id).map(a =>
      `<p>${esc(tarea(a).nombre)}: ${nombreEstado[a.estado]} ${a.estado === 'aprobada' ? hora(a) : ''}</p>`).join('');
    const vacio = !p.presente ? 'No está en casa'
      : await Datos.descansa(p.id) ? '😴 Descansa' : 'Sin tareas';
    return `<article class="tarjeta"><h3>${esc(p.apodo)}</h3>${lineas || `<p>${vacio}</p>`}</article>`;
  }));
  const sinAsignar = deHoy.filter(a => !a.personaId);
  const lineasMensaje = await Promise.all(personas.filter(p => p.rol === 'hijo').map(async p => {
    const suyas = deHoy.filter(a => a.personaId === p.id).map(a => tarea(a).nombre);
    const texto = !p.presente ? '🏃 No está en casa'
      : suyas.length ? suyas.join(', ')
      : await Datos.descansa(p.id) ? '😴 Hoy descansa' : '🎉 Sin tareas';
    return `*${p.apodo}:* ${texto}`;
  }));
  const fechaLarga = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
  const mensaje = [`🏠 *Tareas del ${fechaLarga}*`, '', ...lineasMensaje,
    ...(sinAsignar.length ? ['', `⚠️ Sin asignar: ${sinAsignar.map(a => tarea(a).nombre).join(', ')}`] : [])].join('\n');
  caja.innerHTML = `<h2>Lo que toca hoy</h2>${tarjetas.join('')}
    ${sinAsignar.length ? `<div class="tarjeta alta"><h3>⚠️ Sin nadie que pueda: les toca a ustedes</h3>
      ${sinAsignar.map(a => `<p>${esc(tarea(a).nombre)}</p>`).join('')}</div>` : ''}
    <a class="grande ok whatsapp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(mensaje)}">💬 Mandar por WhatsApp</a>
    <button id="repartir" class="grande">🔄 Repartir de nuevo</button>
    <p>Solo cambia lo que quedó sin alguien que pueda hacerlo.</p>`;
  alTocar('#repartir', async () => { await Datos.repartirHoy(); await mostrar(); });
}

function verAprobar({ personas, tareas, asignaciones }, caja) {
  const lista = asignaciones.filter(a => a.estado === 'por_aprobar');
  const pedidos = asignaciones.filter(a => a.estado === 'no_puedo').map(a => {
    const t = tareas.find(x => x.id === a.tareaId);
    const p = personas.find(x => x.id === a.personaId);
    return `<article class="tarjeta ${t.prioridad}"><h3>${esc(t.nombre)}</h3>
      <p>${esc(p.apodo)} no puede: “${esc(a.motivo)}”</p>
      <div class="fila"><button class="ok aceptar" data-id="${a.id}">Pasar a otra persona</button>
      <button class="no negar" data-id="${a.id}">No aceptar</button></div></article>`;
  }).join('');
  caja.innerHTML = (pedidos ? '<h2>No pueden</h2>' + pedidos : '') + '<h2>Para aprobar</h2>' + (lista.map(a => {
    const t = tareas.find(x => x.id === a.tareaId);
    const p = personas.find(x => x.id === a.personaId);
    return `<article class="tarjeta ${t.prioridad}"><h3>${esc(t.nombre)}</h3>
      <p>${esc(p.apodo)}, ${a.fecha === Datos.hoy() ? 'hoy' : a.fecha.split('-').reverse().join('/')}</p>
      <div class="fila"><button class="ok aprobar" data-id="${a.id}">Aprobar</button>
      <button class="no rechazar" data-id="${a.id}">Rechazar</button></div></article>`;
  }).join('') || '<p>No hay nada para aprobar.</p>') + '<h2>Aprobadas hoy</h2>' +
    (asignaciones.filter(a => a.estado === 'aprobada' && (a.aprobadaEl
      ? Datos.hoy() === new Date(a.aprobadaEl).toLocaleDateString('sv') : a.fecha === Datos.hoy()))
    .map(a => `<article class="tarjeta"><p>${esc(personas.find(p => p.id === a.personaId).apodo)}:
      ${esc(tareas.find(t => t.id === a.tareaId).nombre)} ${hora(a)}</p>
      <button class="deshacer" data-id="${a.id}">↩️ Deshacer</button></article>`).join('') || '<p>Ninguna todavía.</p>');
  alTocar('.deshacer', async id => { await Datos.deshacerAprobacion(id); await mostrar(); });
  alTocar('.aceptar', async id => { await Datos.responderNoPuedo(id, true); await mostrar(); });
  alTocar('.negar', async id => { await Datos.responderNoPuedo(id, false); await mostrar(); });
  alTocar('.aprobar', async id => {
    if (!confirm('¿Aprobar esta tarea?')) return;
    await Datos.cambiarEstado(id, 'aprobada');
    await mostrar();
  });
  alTocar('.rechazar', async id => { await Datos.cambiarEstado(id, 'rechazada'); await mostrar(); });
}

const hora = a => a.aprobadaEl ? new Date(a.aprobadaEl)
  .toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '';

async function darTarea() {
  const [personas, tareas] = await Promise.all([Datos.personas(), Datos.tareas()]);
  dibujar(`<h1>Dar una tarea</h1><form>
    <label>¿A quién?<select name="quien">${personas.filter(p => p.rol === 'hijo')
      .map(p => `<option value="${esc(p.id)}">${esc(p.apodo)}</option>`).join('')}</select></label>
    <label>Tarea<select name="tarea"><option value="">✏️ Escribir una nueva</option>
      ${tareas.map(t => `<option value="${esc(t.id)}">${esc(t.nombre)}</option>`).join('')}</select></label>
    <div id="nueva"><label>Nombre<input name="nombre" maxlength="40" required></label>
      <label>Esfuerzo<select name="esfuerzo"><option value="1">1 liviana</option>
      <option value="2">2 media</option><option value="3">3 pesada</option></select></label></div>
    <button class="grande principal">Dar tarea</button></form>`);
  const form = app.querySelector('form'), campos = form.elements;
  campos.tarea.onchange = () => {
    app.querySelector('#nueva').hidden = !!campos.tarea.value;
    campos.nombre.required = !campos.tarea.value;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const nombre = campos.nombre.value.trim();
    if (!campos.tarea.value && !nombre) return;
    e.submitter.disabled = true;
    try {
      await Datos.darTarea(campos.quien.value, campos.tarea.value, nombre, Number(campos.esfuerzo.value));
      await volver();
    } catch (error) {
      console.error(error);
      alert('No se pudo guardar. Revisá la conexión y probá de nuevo.');
      e.submitter.disabled = false;
    }
  };
}

async function verResumen({ personas, tareas, asignaciones }, caja) {
  const hoy = Datos.hoy();
  const desde = Datos.sumar(hoy, -6);
  const tarjetas = await Promise.all(personas.filter(p => p.rol === 'hijo').map(async p => {
    const suyas = asignaciones.filter(a => a.personaId === p.id);
    const dias = await Promise.all([['Ayer', Datos.sumar(hoy, -1)], ['Hoy', hoy]]
      .map(async ([titulo, fecha]) => {
        const lineas = suyas.filter(a => a.fecha === fecha).map(a =>
          `<p>${esc(tareas.find(t => t.id === a.tareaId).nombre)}: ${nombreEstado[a.estado]}</p>`);
        const vacio = await Datos.descansa(p.id, fecha) ? '😴 Descanso' : 'Sin tareas';
        return `<p><strong>${titulo}</strong></p>${lineas.join('') || `<p>${vacio}</p>`}`;
      }));
    const semana = suyas.filter(a => a.fecha >= desde && a.fecha <= hoy);
    const hechas = semana.filter(a => a.estado === 'aprobada');
    const puntos = hechas.reduce((s, a) => s + tareas.find(t => t.id === a.tareaId).esfuerzo, 0);
    return `<article class="tarjeta"><h3>${esc(p.apodo)}${p.presente ? '' : ' (no está)'}</h3>
      ${dias.join('')}
      <p><strong>Últimos 7 días:</strong> ${hechas.length} de ${semana.length} aprobadas,
      ${puntos} puntos de esfuerzo</p></article>`;
  }));
  caja.innerHTML = '<h2>Cómo viene cada uno</h2>' + tarjetas.join('');
}

async function pantallaEditar() {
  const [personas, tareas] = await Promise.all([Datos.personas(), Datos.tareas()]);
  const botones = (tipo, lista, campo) => `
    <button class="grande principal editar" data-tipo="${tipo}" data-id="">+ Agregar ${tipo === 'tareas' ? 'tarea' : 'persona'}</button>
    ${lista.map(x => `<button class="grande editar" data-tipo="${tipo}" data-id="${x.id}">
      ✏️ ${esc(x[campo])}${tipo === 'tareas' ? `<br><small>${textoFrecuencia(x.frecuenciaDias)}${
        x.frecuenciaDias === 0 && x.ultimaVezHecha ? ' · ya hecha' : ''}</small>` : ''}</button>`).join('')}`;
  dibujar(`<h1>Agregar o cambiar</h1>
    <h2>Tareas</h2>${botones('tareas', tareas, 'nombre')}
    <details ${personasAbiertas ? 'open' : ''}><summary>👨‍👩‍👧 Personas</summary>
      ${botones('personas', personas, 'apodo')}</details>`);
  app.querySelector('details').ontoggle = e => { personasAbiertas = e.target.open; };
  alTocar('.editar', (id, el) => ir(() => formulario(el.dataset.tipo, id)));
}

// ---------- Alta y edición ----------
const niveles = [1, 2, 3, 4, 5];
const campos = {
  personas: [
    ['apodo', 'Apodo', 'text'], ['rol', 'Rol', ['hijo', 'adulto']],
    ['sexo', 'Sexo', ['mujer', 'varon']], ['capacidad', 'Capacidad (de 1 a 5: cuanto más alto, tareas más difíciles puede hacer)', niveles],
    ['presente', 'Está en casa (si no está, no le tocan tareas)', 'checkbox']
  ],
  tareas: [
    ['nombre', 'Nombre', 'text'], ['prioridad', 'Prioridad (qué tan urgente es: las altas se reparten primero)', ['alta', 'media', 'baja']],
    ['esfuerzo', 'Esfuerzo (cuánto cansa: 1 liviana, 2 media, 3 pesada)', [1, 2, 3]],
    ['capacidadMinima', 'Capacidad mínima (qué tan difícil es: solo le toca a quien tenga este número o más)', niveles],
    ['quienPuede', 'Quién puede (a quiénes les puede tocar)', ['todos', 'varones', 'mujeres']],
    ['soloAdultos', 'No apta para hijos (no se sortea, la hacen los adultos)', 'checkbox'],
    ['frecuenciaDias', '¿Cada cuánto se hace? (cuándo vuelve a tocar después de aprobada)', 'frecuencia']
  ]
};
const frecuencias = {
  0: 'Una sola vez', 1: 'Todos los días', 2: 'Cada 2 días', 3: 'Cada 3 días',
  7: 'Una vez por semana', 15: 'Cada 15 días', 30: 'Una vez por mes'
};
const textoFrecuencia = n => frecuencias[n] || `Cada ${n} días`;
const numericos = ['capacidad', 'esfuerzo', 'capacidadMinima', 'frecuenciaDias'];

async function formulario(tipo, id) {
  const item = (await Datos[tipo]()).find(x => x.id === id) ||
    { presente: true, frecuenciaDias: 1 };
  const campo = ([clave, texto, clase]) => {
    const valor = item[clave] ?? '';
    if (clase === 'frecuencia') {
      const opciones = [...new Set([...Object.keys(frecuencias).map(Number), Number(valor)])]
        .sort((a, b) => a - b);
      return `<label>${texto}<select name="${clave}">
        ${opciones.map(n => `<option value="${n}" ${n === Number(valor) ? 'selected' : ''}>${textoFrecuencia(n)}</option>`).join('')}
        </select></label>`;
    }
    if (Array.isArray(clase)) return `<label>${texto}<select name="${clave}">
      ${clase.map(o => `<option ${String(o) === String(valor) ? 'selected' : ''}>${o}</option>`).join('')}
      </select></label>`;
    if (clase === 'checkbox') return `<label><input type="checkbox" name="${clave}"
      ${valor ? 'checked' : ''}>${texto}</label>`;
    return `<label>${texto}<input type="${clase}" name="${clave}" value="${esc(valor)}"
      ${clase === 'number' ? 'min="0" step="1"' : 'maxlength="40"'} required></label>`;
  };
  dibujar(`<h1>${id ? 'Editar' : 'Agregar'} ${tipo === 'personas' ? 'persona' : 'tarea'}</h1>
    <form>${campos[tipo].map(campo).join('')}
    <button class="grande principal">Guardar</button></form>
    ${id ? '<button type="button" class="grande no" id="borrar">🗑️ Borrar</button>' : ''}`);
  let confirmado = false;
  alTocar('#borrar', async (_, boton) => {
    if (!confirmado) {
      confirmado = true;
      boton.textContent = '¿Seguro? Se borra también su historial. Tocá de nuevo';
      return;
    }
    await Datos.borrar(tipo, id);
    await volver();
  });
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const nuevo = { id };
    campos[tipo].forEach(([clave, , clase]) => {
      const el = e.target.elements[clave];
      nuevo[clave] = clase === 'checkbox' ? el.checked
        : numericos.includes(clave) ? Number(el.value) : el.value.trim();
    });
    if (nuevo.apodo === '' || nuevo.nombre === '') return;
    e.submitter.disabled = true;
    await Datos.guardar(tipo, nuevo);
    await volver();
  };
}

// Al volver a la app, trae los cambios de los otros celus (sin pisar formularios).
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !sorteando && !app.querySelector('form')) mostrar();
});

// En la app instalada puede faltar el código: se pega el link del QR.
function pedirCodigo() {
  app.insertAdjacentHTML('beforeend', `<form><label>Pegá el link del QR o el código
    <input name="codigo" autocomplete="off" required></label>
    <button class="grande principal">Entrar</button></form>`);
  app.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const v = e.target.codigo.value.trim();
    const c = v.includes('#') ? new URLSearchParams(v.split('#')[1]).get('familia') : v;
    try { localStorage.setItem('familia', c || ''); } catch { /* sin memoria */ }
    history.replaceState(history.state, '', '#familia=' + encodeURIComponent(c || ''));
    mostrar();
  };
}

let instalador = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  instalador = e;
  if (historial.length === 1) mostrar();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

ir(inicio);
