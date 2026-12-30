// Todo lo que lee o guarda datos vive acá. Para usar un servidor,
// reemplazá el interior de estas funciones por llamadas fetch().
const Datos = (() => {
  const CLAVE = 'tareasCasa.v2';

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

  function leer() {
    const texto = localStorage.getItem(CLAVE);
    if (texto) return JSON.parse(texto);
    const d = inventar();
    escribir(d);
    return d;
  }
  const escribir = d => localStorage.setItem(CLAVE, JSON.stringify(d));

  // Un día de descanso por persona y semana, en días distintos mientras alcancen.
  function sortearDescansos(d, fecha) {
    const inicio = lunes(fecha);
    const semana = d.descansos.filter(x => lunes(x.fecha) === inicio);
    const usos = [0, 1, 2, 3, 4, 5, 6].map(n => ({
      fecha: sumar(inicio, n),
      total: semana.filter(x => x.fecha === sumar(inicio, n)).length
    }));
    mezclar(d.personas).forEach(p => {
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
    (!t.soloAdultos || p.rol === 'adulto');

  // ---------- Reparto (más adelante esta decisión la toma una IA) ----------
  async function repartirTareas({ tareas, personas, asignaciones, descansos, fecha }) {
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
      if (asignaciones.some(a => a.tareaId === t.id &&
        (a.fecha === fecha || a.estado === 'por_aprobar'))) return false;
      if (!t.ultimaVezHecha) return true;
      return t.frecuenciaDias > 0 && dias(t.ultimaVezHecha, fecha) >= t.frecuenciaDias;
    }).sort((a, b) => peso[a.prioridad] - peso[b.prioridad] || b.esfuerzo - a.esfuerzo);

    return tocan.map(t => {
      const posibles = personas.filter(p => puede(p, t, descansos, fecha));
      if (!posibles.length) return { tareaId: t.id, personaId: null }; // sin asignar

      const minima = Math.min(...posibles.map(p => carga[p.id]));
      let parejos = posibles.filter(p => carga[p.id] === minima);
      const anterior = asignaciones
        .filter(a => a.tareaId === t.id && a.personaId)
        .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
      const sinRepetir = parejos.filter(p => p.id !== anterior?.personaId);
      if (sinRepetir.length) parejos = sinRepetir;
      const elegido = mezclar(parejos)[0];
      carga[elegido.id] += t.esfuerzo;
      return { tareaId: t.id, personaId: elegido.id };
    });
  }

  // Se puede llamar las veces que haga falta: nadie pierde una tarea que
  // todavía puede hacer. Solo se reparte lo nuevo o lo que quedó sin dueño.
  async function repartirHoy() {
    const d = leer();
    const fecha = hoy();
    sortearDescansos(d, fecha);
    d.asignaciones = d.asignaciones.filter(a => {
      if (a.fecha !== fecha || ['por_aprobar', 'aprobada'].includes(a.estado)) return true;
      const p = d.personas.find(x => x.id === a.personaId);
      const t = d.tareas.find(x => x.id === a.tareaId);
      return p && t && puede(p, t, d.descansos, fecha, a.estado);
    });
    const nuevas = await repartirTareas({ ...d, fecha });
    nuevas.forEach(n => d.asignaciones.push(
      { id: nuevoId(), ...n, fecha, estado: 'pendiente' }));
    escribir(d);
  }

  return {
    hoy,
    sumar,
    repartirHoy,
    // En la versión final el PIN se valida en el servidor, nunca en el navegador.
    async validarPin(pin) { return pin === '1234'; },
    // Lo que puede ver un hijo: sin capacidades.
    async nombres(rol) {
      return leer().personas.filter(p => p.rol === rol)
        .map(({ id, apodo }) => ({ id, apodo }));
    },
    async personas() { return leer().personas; },
    async tareas() { return leer().tareas; },
    async asignaciones() { return leer().asignaciones; },
    async descansa(personaId, fecha = hoy()) {
      return leer().descansos.some(x => x.personaId === personaId && x.fecha === fecha);
    },
    async guardarPresentes(ausentes) {
      const d = leer();
      d.personas.forEach(p => { p.presente = !ausentes.includes(p.id); });
      escribir(d);
    },
    async cambiarEstado(id, estado) {
      const d = leer();
      const a = d.asignaciones.find(x => x.id === id);
      if (!a) return;
      a.estado = estado;
      if (estado === 'rechazada' && a.fecha < hoy()) {
        // El original queda en el historial y se crea uno para rehacer hoy.
        d.asignaciones = d.asignaciones.filter(x =>
          !(x.tareaId === a.tareaId && x.fecha === hoy() && x.estado === 'pendiente'));
        d.asignaciones.push({ ...a, id: nuevoId(), fecha: hoy() });
      }
      if (estado === 'aprobada') {
        const t = d.tareas.find(x => x.id === a.tareaId);
        if (t && (!t.ultimaVezHecha || a.fecha > t.ultimaVezHecha)) t.ultimaVezHecha = a.fecha;
      }
      escribir(d);
    },
    // tipo: 'personas' o 'tareas'. Sin id, crea uno nuevo.
    async guardar(tipo, item) {
      const d = leer();
      const existente = d[tipo].find(x => x.id === item.id);
      if (existente) Object.assign(existente, item);
      else d[tipo].push({
        ...(tipo === 'tareas' ? { ultimaVezHecha: null } : {}),
        ...item,
        id: nuevoId()
      });
      escribir(d);
      await repartirHoy();
    },
    // Borra también su historial.
    async borrar(tipo, id) {
      const d = leer();
      const clave = tipo === 'personas' ? 'personaId' : 'tareaId';
      d[tipo] = d[tipo].filter(x => x.id !== id);
      d.asignaciones = d.asignaciones.filter(a => a[clave] !== id);
      if (tipo === 'personas') d.descansos = d.descansos.filter(x => x.personaId !== id);
      escribir(d);
      await repartirHoy();
    }
  };
})();
