(function () {
  var l = document.getElementById("aura-fonts-stylesheet");
  if (!l) return;
  var activate = function () {
    l.media = "all";
  };
  if (l.sheet) {
    activate();
    return;
  }
  l.addEventListener("load", activate, { once: true });
})();
