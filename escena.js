// Solo decoración: no toca datos ni lógica de la app.
(() => {
  const app = document.getElementById('app');
  const volver = document.getElementById('volver');

  // El cielo cambia según la hora.
  const pintarCielo = () => {
    const h = new Date().getHours();
    document.body.dataset.momento = h >= 6 && h < 12 ? 'manana' : h >= 12 && h < 18 ? 'dia' : h >= 18 && h < 20 ? 'tarde' : 'noche';
  };
  pintarCielo();
  setInterval(pintarCielo, 60000);

  // Anima la entrada solo al cambiar de pantalla, no en cada actualización.
  let anterior = '';
  new MutationObserver(() => {
    document.body.classList.toggle('adentro', !volver.hidden);
    const titulo = app.querySelector('h1, .pestana.activo')?.textContent || '';
    app.classList.remove('entra');
    if (titulo === anterior) return;
    anterior = titulo;
    void app.offsetWidth;
    app.classList.add('entra');
  }).observe(app, { childList: true });
  // Al terminar, se saca la clase para que no se repita.
  app.addEventListener('animationend', e => {
    if (e.target === app.lastElementChild) app.classList.remove('entra');
  });

  // Estrellitas al marcar o aprobar una tarea.
  document.addEventListener('click', e => {
    const boton = e.target.closest('.hecha, .aprobar');
    if (!boton || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = boton.getBoundingClientRect();
    for (let i = 0; i < 14; i++) {
      const s = document.createElement('i'), a = i / 14 * Math.PI * 2;
      s.className = 'chispa';
      s.textContent = i % 2 ? '⭐' : '✨';
      s.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;--x:${Math.cos(a) * 110}px;--y:${Math.sin(a) * 80}px`;
      document.body.append(s);
      setTimeout(() => s.remove(), 800);
    }
  }, true);
})();
