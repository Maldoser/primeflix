/* Animações comuns às páginas internas: barra de progresso, cabeçalho e revelar ao rolar */

(function () {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.documentElement.classList.add('fx-anim');

  /* barra de progresso no topo */
  const barTrack = document.createElement('div');
  barTrack.className = 'fx-progress';
  barTrack.setAttribute('aria-hidden', 'true');
  const barFill = document.createElement('span');
  barTrack.appendChild(barFill);
  document.body.prepend(barTrack);

  /* cabeçalho ganha sombra ao sair do topo */
  const header = document.querySelector('.site-header');
  let ticking = false;

  function frame() {
    const y = window.scrollY;
    if (header) header.classList.toggle('is-stuck', y > 24);
    ticking = false;
  }

  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(frame);
    },
    { passive: true }
  );
  frame();

  /* revelar os blocos conforme entram na tela */
  const targets = Array.from(
    document.querySelectorAll(
      'main h1, main .panel, main .side-card, main section, main .guide-head, .tutorial-cta, main .step-card'
    )
  ).filter((node, index, list) => list.indexOf(node) === index);

  if (reduced || !('IntersectionObserver' in window)) {
    targets.forEach((node) => node.classList.add('is-in'));
    return;
  }

  targets.forEach((node, index) => {
    node.setAttribute('data-reveal', '');
    node.classList.add('d' + ((index % 3) + 1));
  });

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.06 }
  );

  targets.forEach((node) => observer.observe(node));
})();
