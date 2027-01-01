// Todo lo que lee o guarda datos vive acá (en Supabase).
const Datos = (() => {
  // ▼▼▼ COMPLETÁ ESTOS DOS DATOS (Supabase > Project Settings > API Keys) ▼▼▼
  const URL_PROYECTO = 'https://ymuwhxrnuqzdwgsbtdjv.supabase.co';
  const CLAVE_PUBLICA = 'sb_publishable_8YUh1ymTiHCXQLOoNEZdUw__4ld1zx-'; // nunca pongas la "secret"
  // ▲▲▲

  // ---------- Fechas (hora local) ----------
  const aTexto = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map(n => String(n).padStart(2, '0')).join('-');
  const aFecha = t => new Date(t + 'T12:00:00');
  const sumar = (t, n) => { const d = aFecha(t); d.setDate(d.getDate() + n); return aTexto(d); };
  const hoy = () => aTexto(new Date());
  const dias = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 86400000);
  const lunes = t => sumar(t, -((aFecha(t).getDay() + 6) % 7));
  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const mezclar = lista => {
    const l = [...lista];
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };

  // ---------- Datos inventados ----------
  function inventar() {
    const p = (id, apodo, rol, sexo, capacidad) =>
      ({ id, apodo, rol, sexo, capacidad, presente: true });
    return {
      personas: [
        p('p1', 'Mami', 'adulto', 'mujer', 5), p('p2', 'Papi', 'adulto', 'varon', 5),
        p('p3', 'Sofi', 'hijo', 'mujer', 4), p('p4', 'Tomi', 'hijo', 'varon', 3),
        p('p5', 'Juli', 'hijo', 'mujer', 2)
      ],
      tareas: [], // las cargan Mamá o Papá desde el panel
      asignaciones: [],
      descansos: []
    };
  }

  // ---------- Conexión ----------
  // El código de la familia llega en la dirección del QR (#familia=...)
  // y queda recordado en el celu.
  function codigo() {
    const delLink = new URLSearchParams(location.hash.slice(1)).get('familia');
    try {
      if (delLink) localStorage.setItem('familia', delLink);
      return delLink || localStorage.getItem('familia') || '';
    } catch { return delLink || ''; }
  }

  async function llamar(funcion, parametros = {}) {
    const r = await fetch(`${URL_PROYECTO}/rest/v1/rpc/${funcion}`, {
      method: 'POST',
      signal: AbortSignal.timeout(15000), // que no quede esperando para siempre
      headers: { apikey: CLAVE_PUBLICA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_codigo: codigo(), ...parametros })
    });
    if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
    return r.json();
  }

  async function traer() {
    const fila = await llamar('leer');
    if (!fila) throw new Error('Código de familia incorrecto: entrá con el QR.');
    if (!fila.datos.personas) fila.datos = inventar(); // primera vez
    return fila;
  }

  // Si varias partes de la pantalla piden datos a la vez, se baja una sola vez.
  let pedido = null;
  async function leer() {
    pedido ||= traer().finally(() => { pedido = null; });
    return (await pedido).datos;
  }

  // Lee, cambia y guarda. Si otro celu guardó en el medio, vuelve a intentar.
  async function modificar(cambio) {
    for (let intento = 0; intento < 5; intento++) {
      const { datos, version } = await traer();
      const antes = JSON.stringify(datos);
      await cambio(datos);
      if (version > 0 && JSON.stringify(datos) === antes) return datos;
      if (await llamar('guardar', { p_datos: datos, p_version: version })) {
        pedido = null;
        return datos;
      }
    }
    throw new Error('No se pudo guardar. Probá de nuevo.');
  }

  // Un día de descanso por persona y semana, en días distintos mientras alcancen.
  function sortearDescansos(d, fecha) {
    const inicio = lunes(fecha);
    const semana = d.descansos.filter(x => lunes(x.fecha) === inicio);
    const usos = [0, 1, 2, 3, 4, 5, 6].map(n => ({
      fecha: sumar(inicio, n),
      total: semana.filter(x => x.fecha === sumar(inicio, n)).length
    }));
    mezclar(d.personas.filter(p => p.rol === 'hijo')).forEach(p => {
      if (semana.some(x => x.personaId === p.id)) return;
      const dia = mezclar(usos).sort((a, b) => a.total - b.total)[0];
      dia.total++;
      d.descansos.push({ personaId: p.id, fecha: dia.fecha });
    });
  }

  // Un rechazo para rehacer sigue siendo tuyo aunque hoy descanses.
  const puede = (p, t, descansos, fecha, estado) =>
    p.presente &&
    (estado === 'rechazada' ||
      !descansos.some(x => x.personaId === p.id && x.fecha === fecha)) &&
    p.capacidad >= t.capacidadMinima &&
    (t.quienPuede === 'todos' ||
      p.sexo === (t.quienPuede === 'varones' ? 'varon' : 'mujer')) &&
    p.rol === 'hijo' && !t.soloAdultos; // los adultos solo administran

  // ---------- Rotación ----------
  const DIAS_SIN_REPETIR = 3;
  const hecha = a => ['por_aprobar', 'aprobada'].includes(a.estado);

  // 0 = puede tocarle. Más alto = la hizo hace menos.
  function reciente(asignaciones, personaId, tareaId, fecha) {
    const hace = asignaciones
      .filter(a => a.personaId === personaId && a.tareaId === tareaId && a.fecha < fecha && hecha(a))
      .map(a => dias(a.fecha, fecha));
    return Math.max(0, DIAS_SIN_REPETIR + 1 - Math.min(...hace));
  }

  // Quién la tiene sin hacer. Los reemplazos de un día no se la quedan.
  function duenioPendiente(asignaciones, tareaId, fecha) {
    const previas = asignaciones.filter(a => a.tareaId === tareaId && a.fecha < fecha)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const desde = previas.filter(hecha).pop()?.fecha || '';
    return previas.filter(a => a.fecha > desde && a.personaId && !a.reemplazo &&
      ['pendiente', 'rechazada'].includes(a.estado)).pop();
  }

  // ---------- Reparto (más adelante esta decisión la toma una IA) ----------
  async function repartirTareas({ tareas, personas, asignaciones, descansos, excusas = [], fecha }) {
    const peso = { alta: 0, media: 1, baja: 2 };
    const esfuerzo = id => tareas.find(t => t.id === id)?.esfuerzo || 0;
    const carga = {};
    personas.forEach(p => {
      carga[p.id] = asignaciones
        .filter(a => a.personaId === p.id &&
          // Hoy cuenta lo asignado; de días anteriores, solo lo que se hizo.
          (a.fecha === fecha || ['aprobada', 'por_aprobar'].includes(a.estado)) &&
          dias(a.fecha, fecha) >= 0 && dias(a.fecha, fecha) < 7)
        .reduce((s, a) => s + esfuerzo(a.tareaId), 0);
    });

    const tocan = mezclar(tareas).filter(t => {
      const suyas = asignaciones.filter(a => a.tareaId === t.id);
      if (suyas.some(a => a.fecha === fecha || a.estado === 'no_puedo')) return false;
      // Lo hecho sin aprobar cuenta para la frecuencia, pero no frena la próxima vez.
      const ultima = [t.ultimaVezHecha, ...suyas.filter(a => a.estado === 'por_aprobar')
        .map(a => a.fecha)].filter(Boolean).sort().pop();
      return !ultima || (t.frecuenciaDias > 0 && dias(ultima, fecha) >= t.frecuenciaDias);
    }).sort((a, b) => peso[a.prioridad] - peso[b.prioridad] || b.esfuerzo - a.esfuerzo);

    const excusado = (p, t) => excusas.some(x =>
      x.tareaId === t.id && x.personaId === p.id && x.fecha === fecha);
    const sirve = (p, t) => puede(p, t, descansos, fecha) && !excusado(p, t);
    const cuantas = {};
    personas.forEach(p => {
      cuantas[p.id] = asignaciones.filter(a => a.personaId === p.id && a.fecha === fecha).length;
    });

    const castigo = (p, t) => reciente(asignaciones, p.id, t.id, fecha);

    // 1) Lo que quedó sin hacer vuelve a quien lo tenía. Si hoy no puede,
    //    lo cubre otro solo por hoy.
    const fijas = new Map(); // tarea -> datos de la pendiente
    const cubiertas = new Set();
    tocan.forEach(t => {
      const deuda = duenioPendiente(asignaciones, t.id, fecha);
      if (!deuda) return;
      const p = personas.find(x => x.id === deuda.personaId);
      if (!p) return;
      // Lo que dieron los papás sigue siendo suyo aunque descanse.
      if (!deuda.especial && !sirve(p, t)) { cubiertas.add(t.id); return; }
      fijas.set(t.id, { personaId: p.id, estado: deuda.estado, fija: true,
        ...(deuda.especial ? { especial: true } : {}),
        ...(deuda.forzada ? { forzada: true } : {}) });
      cuantas[p.id]++;
      carga[p.id] += t.esfuerzo;
    });

    // 2) Urgentes: una al azar para cada uno que no tenga, sin repetir las recientes.
    const altas = tocan.filter(t => t.prioridad === 'alta');
    const duenio = new Map(); // tarea -> persona
    const buscar = (p, probadas) => mezclar(altas).some(t => {
      if (fijas.has(t.id) || probadas.has(t.id) || !sirve(p, t) || castigo(p, t)) return false;
      probadas.add(t.id);
      if (duenio.has(t.id) && !buscar(duenio.get(t.id), probadas)) return false;
      duenio.set(t.id, p);
      return true;
    });
    mezclar(personas).filter(p => !cuantas[p.id]).forEach(p => buscar(p, new Set()));
    duenio.forEach((p, id) => { cuantas[p.id]++; carga[p.id] += esfuerzo(id); });

    const mejor = (lista, t) => mezclar(lista).sort((a, b) =>
      castigo(a, t) - castigo(b, t) || cuantas[a.id] - cuantas[b.id] || carga[a.id] - carga[b.id])[0];

    // 3) Todas las urgentes salen. Si los que pueden descansan, se corta un descanso.
    const salen = altas.map(t => {
      if (fijas.has(t.id)) return { tareaId: t.id, ...fijas.get(t.id) };
      let elegido = duenio.get(t.id), forzada = false;
      if (!elegido) {
        elegido = mejor(personas.filter(p => sirve(p, t)), t);
        if (!elegido) {
          elegido = mejor(personas.filter(p => puede(p, t, [], fecha) && !excusado(p, t)), t);
          forzada = !!elegido;
        }
        if (!elegido) return { tareaId: t.id, personaId: null }; // avisar a los papás
        cuantas[elegido.id]++;
        carga[elegido.id] += t.esfuerzo;
      }
      return { tareaId: t.id, personaId: elegido.id,
        ...(forzada ? { forzada: true } : {}),
        ...(cubiertas.has(t.id) ? { reemplazo: true } : {}) };
    });

    // 4) Medias y después bajas: solo para quien hoy tiene menos esfuerzo que el resto.
    const resto = tocan.filter(t => t.prioridad !== 'alta');
    resto.filter(t => fijas.has(t.id)).forEach(t => salen.push({ tareaId: t.id, ...fijas.get(t.id) }));
    resto.filter(t => t.soloAdultos).forEach(t => salen.push({ tareaId: t.id, personaId: null }));
    const disponibles = personas.filter(p => p.presente && p.rol === 'hijo' &&
      !descansos.some(x => x.personaId === p.id && x.fecha === fecha));
    const deHoy = {};
    [...asignaciones.filter(a => a.fecha === fecha), ...salen].forEach(a => {
      deHoy[a.personaId] = (deHoy[a.personaId] || 0) + esfuerzo(a.tareaId);
    });
    // Las que hace más que no se hacen van primero.
    const libres = resto.filter(t => !fijas.has(t.id) && !t.soloAdultos).sort((a, b) =>
      peso[a.prioridad] - peso[b.prioridad] ||
      (a.ultimaVezHecha || '').localeCompare(b.ultimaVezHecha || ''));
    let hubo = true;
    while (hubo) {
      hubo = false;
      for (const t of [...libres]) {
        const media = disponibles.reduce((s, p) => s + (deHoy[p.id] || 0), 0) / disponibles.length;
        const p = disponibles.filter(p => sirve(p, t) &&
            (!deHoy[p.id] || deHoy[p.id] < media))
          .sort((a, b) => (deHoy[a.id] || 0) - (deHoy[b.id] || 0) ||
            castigo(a, t) - castigo(b, t) || carga[a.id] - carga[b.id])[0];
        if (!p) continue;
        salen.push({ tareaId: t.id, personaId: p.id,
          ...(cubiertas.has(t.id) ? { reemplazo: true } : {}) });
        deHoy[p.id] = (deHoy[p.id] || 0) + t.esfuerzo;
        libres.splice(libres.indexOf(t), 1);
        hubo = true;
      }
    }
    return salen;
  }

  // Si alguien quedó sin nada, se le pasa una tarea sin hacer de otro que
  // tenga dos o más, o que tenga más nivel.
  function nivelar(d, fecha) {
    const deHoy = id => d.asignaciones.filter(a => a.personaId === id && a.fecha === fecha);
    mezclar(d.personas).sort((a, b) => a.capacidad - b.capacidad).forEach(p => {
      if (deHoy(p.id).length) return;
      const donantes = [...d.personas].sort((a, b) =>
        deHoy(b.id).length - deHoy(a.id).length || b.capacidad - a.capacidad);
      for (const otro of donantes) {
        if (deHoy(otro.id).length < 2 && otro.capacidad <= p.capacidad) continue;
        const a = deHoy(otro.id).find(x => {
          const t = d.tareas.find(t => t.id === x.tareaId);
          return x.estado === 'pendiente' && !x.fija && !x.forzada && puede(p, t, d.descansos, fecha) &&
            !reciente(d.asignaciones, p.id, t.id, fecha) &&
            !(d.excusas || []).some(e =>
              e.tareaId === t.id && e.personaId === p.id && e.fecha === fecha);
        });
        if (a) { Object.assign(a, { id: nuevoId(), personaId: p.id }); return; }
      }
    });
  }

  // Se puede llamar las veces que haga falta: nadie pierde una tarea que
  // todavía puede hacer. Solo se reparte lo nuevo o lo que quedó sin dueño.
  const repartirHoy = () => modificar(repartir);
  async function repartir(d) {
    const fecha = hoy();
    sortearDescansos(d, fecha);
    d.asignaciones = d.asignaciones.filter(a => {
      if (a.fecha !== fecha || ['por_aprobar', 'aprobada', 'no_puedo'].includes(a.estado)) return true;
      const p = d.personas.find(x => x.id === a.personaId);
      const t = d.tareas.find(x => x.id === a.tareaId);
      if (a.especial) return p && t;
      return p && t && puede(p, t, d.descansos, fecha, a.forzada ? 'rechazada' : a.estado);
    });
    const nuevas = await repartirTareas({ ...d, fecha });
    nuevas.forEach(n => d.asignaciones.push(
      { id: nuevoId(), fecha, estado: 'pendiente', ...n }));
    nivelar(d, fecha);
  }

  return {
    hoy,
    sumar,
    repartirHoy,
    // El PIN se compara en el servidor.
    async validarPin(pin) { return llamar('validar_pin', { p_pin: pin }); },
    // Lo que puede ver un hijo: sin capacidades.
    async nombres(rol) {
      return (await leer()).personas.filter(p => p.rol === rol)
        .map(({ id, apodo }) => ({ id, apodo }));
    },
    async personas() { return (await leer()).personas; },
    async tareas() { return (await leer()).tareas; },
    async asignaciones() { return (await leer()).asignaciones; },
    async descansa(personaId, fecha = hoy()) {
      return (await leer()).descansos.some(x => x.personaId === personaId && x.fecha === fecha);
    },
    async deshacerAprobacion(id) {
      await modificar(d => {
        const a = d.asignaciones.find(x => x.id === id);
        if (!a || a.estado !== 'aprobada') return;
        a.estado = 'por_aprobar';
        delete a.aprobadaEl;
        const t = d.tareas.find(x => x.id === a.tareaId);
        if (t) t.ultimaVezHecha = d.asignaciones
          .filter(x => x.tareaId === t.id && x.estado === 'aprobada')
          .map(x => x.fecha).sort().pop() || null;
      });
    },
    // Los papás dan una tarea (de la lista o nueva) a un hijo, aunque descanse.
    async darTarea(personaId, tareaId, nombre, esfuerzo) {
      const idTarea = tareaId || nuevoId(), idAsignacion = nuevoId();
      await modificar(async d => {
        if (!tareaId) d.tareas.push({ id: idTarea, nombre, esfuerzo, prioridad: 'alta',
          capacidadMinima: 1, quienPuede: 'todos', soloAdultos: false,
          frecuenciaDias: 0, ultimaVezHecha: null });
        d.asignaciones = d.asignaciones.filter(a => !(a.tareaId === idTarea &&
          a.fecha === hoy() && a.estado === 'pendiente'));
        d.asignaciones.push({ id: idAsignacion, tareaId: idTarea, personaId, fecha: hoy(),
          estado: 'pendiente', fija: true, especial: true });
        await repartir(d);
      });
    },
    async notas() { return (await leer()).notas || []; },
    async guardarNota(id, texto) {
      const idNuevo = nuevoId();
      await modificar(d => {
        d.notas ||= [];
        const nota = d.notas.find(x => x.id === id);
        if (nota) nota.texto = texto;
        else d.notas.push({ id: idNuevo, texto });
      });
    },
    async borrarNota(id) {
      await modificar(d => { d.notas = (d.notas || []).filter(x => x.id !== id); });
    },
    async cambiarApodo(id, apodo) {
      await modificar(d => {
        const p = d.personas.find(x => x.id === id);
        if (p) p.apodo = apodo;
      });
    },
    async guardarPresentes(ausentes) {
      await modificar(d => {
        d.personas.forEach(p => { p.presente = !ausentes.includes(p.id); });
      });
    },
    async cambiarEstado(id, estado) {
      await modificar(d => {
        const a = d.asignaciones.find(x => x.id === id);
        if (!a) return;
        a.estado = estado;
        if (estado === 'rechazada' && a.fecha < hoy()) {
          // El original queda en el historial y se crea uno para rehacer hoy.
          d.asignaciones = d.asignaciones.filter(x =>
            !(x.tareaId === a.tareaId && x.fecha === hoy() && x.estado === 'pendiente'));
          d.asignaciones.push({ ...a, id: nuevoId(), estado, fecha: hoy() });
        }
        if (estado === 'aprobada') {
          a.aprobadaEl = new Date().toISOString();
          const t = d.tareas.find(x => x.id === a.tareaId);
          if (t && (!t.ultimaVezHecha || a.fecha > t.ultimaVezHecha)) t.ultimaVezHecha = a.fecha;
        }
      });
    },
    // El hijo avisa que no puede; queda esperando respuesta.
    async noPuedo(id, motivo) {
      await modificar(d => {
        const a = d.asignaciones.find(x => x.id === id);
        if (!a || !['pendiente', 'rechazada'].includes(a.estado)) return;
        Object.assign(a, { estadoAntes: a.estado, estado: 'no_puedo', motivo, respuesta: null });
      });
    },
    // Si se acepta, la tarea se le da hoy a otra persona.
    async responderNoPuedo(id, aceptar) {
      await modificar(async d => {
        const a = d.asignaciones.find(x => x.id === id);
        if (!a || a.estado !== 'no_puedo') return;
        if (!aceptar) {
          Object.assign(a, { estado: a.estadoAntes, respuesta: 'no', fecha: hoy() });
          return;
        }
        d.excusas = (d.excusas || []).filter(x => x.fecha === hoy());
        d.excusas.push({ tareaId: a.tareaId, personaId: a.personaId, fecha: hoy() });
        d.asignaciones = d.asignaciones.filter(x => x.id !== id);
        await repartir(d);
      });
    },
    // tipo: 'personas' o 'tareas'. Sin id, crea uno nuevo.
    async guardar(tipo, item) {
      const idNuevo = nuevoId();
      await modificar(async d => {
        const existente = d[tipo].find(x => x.id === item.id);
        if (existente) Object.assign(existente, item);
        else d[tipo].push({
          ...(tipo === 'tareas' ? { ultimaVezHecha: null } : {}),
          ...item,
          id: idNuevo
        });
        await repartir(d);
      });
    },
    // Borra también su historial.
    async borrar(tipo, id) {
      const clave = tipo === 'personas' ? 'personaId' : 'tareaId';
      await modificar(async d => {
        d[tipo] = d[tipo].filter(x => x.id !== id);
        d.asignaciones = d.asignaciones.filter(a => a[clave] !== id);
        if (tipo === 'personas') d.descansos = d.descansos.filter(x => x.personaId !== id);
        await repartir(d);
      });
    }
  };
})();
