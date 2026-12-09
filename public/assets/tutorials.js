const tabs = [...document.querySelectorAll('.device-tab')];
const panels = [...document.querySelectorAll('.device-panel')];

if (tabs.length && panels.length) {
  const ids = panels.map((panel) => panel.id);

  function activate(tab, { focus = false } = {}) {
    tabs.forEach((item) => {
      const active = item === tab;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
    });

    panels.forEach((panel) => {
      panel.hidden = panel.id !== tab.getAttribute('aria-controls');
    });

    if (focus) tab.focus();
    history.replaceState(null, '', `#${tab.getAttribute('aria-controls')}`);
  }

  tabs.forEach((tab) => {
    tab.tabIndex = tab.classList.contains('is-active') ? 0 : -1;

    tab.addEventListener('click', () => activate(tab));

    tab.addEventListener('keydown', (event) => {
      const index = tabs.indexOf(tab);
      let next = null;
      if (event.key === 'ArrowRight') next = tabs[(index + 1) % tabs.length];
      if (event.key === 'ArrowLeft') next = tabs[(index - 1 + tabs.length) % tabs.length];
      if (event.key === 'Home') next = tabs[0];
      if (event.key === 'End') next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      activate(next, { focus: true });
    });
  });

  const fromHash = window.location.hash.replace('#', '');
  if (ids.includes(fromHash)) {
    const tab = tabs.find((item) => item.getAttribute('aria-controls') === fromHash);
    if (tab) activate(tab);
  }
}
