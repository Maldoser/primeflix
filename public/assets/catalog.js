/* Catálogo em trilho horizontal: as telas passam de lado conforme o scroll. */
(() => {
  const root = document.getElementById('catalog-scroll');
  if (!root) return;

  const sticky = root.querySelector('.catalog-sticky');
  const track = root.querySelector('.real-app-track');
  const slides = [...root.querySelectorAll('.real-app-slide')];
  const progressBar = root.querySelector('.catalog-progress span');
  const header = document.querySelector('.site-header');
  if (!sticky || !track || !slides.length) return;

  let frame = 0;
  const stickyGap = () => (header ? header.getBoundingClientRect().height : 72) + 8;

  function metrics() {
    const scrollable = Math.max(0, root.offsetHeight - sticky.offsetHeight);
    const scrolled = stickyGap() - root.getBoundingClientRect().top;
    return {
      scrollable,
      progress: scrollable > 0 ? Math.min(1, Math.max(0, scrolled / scrollable)) : 0
    };
  }

  function update() {
    frame = 0;
    const { progress } = metrics();
    const shift = progress * (slides.length - 1) * 100;
    track.style.transform = `translate3d(${-shift.toFixed(3)}%, 0, 0)`;
    if (progressBar) progressBar.style.width = `${(progress * 100).toFixed(1)}%`;
    const active = Math.round(progress * (slides.length - 1));
    slides.forEach((slide, index) => {
      slide.setAttribute('aria-hidden', String(index !== active));
    });
  }

  function requestUpdate() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate);
  update();
})();
