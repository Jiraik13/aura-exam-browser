(function () {
  var l = document.getElementById('aura-fonts-stylesheet');
  if (!l) return;

  var activate = function () {
    l.media = 'all';
  };

  // If stylesheet is already loaded (e.g. cache), activate immediately.
  if (l.sheet) {
    activate();
    return;
  }

  // Otherwise activate after load.
  l.addEventListener('load', activate, { once: true });
})();
