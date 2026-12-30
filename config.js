(function (root, make) {
  const m = make();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.BoardConfig = m;
})(this, function () {
  return Object.freeze({
    owner: 'I-Am-Mr-Butler',
    repo: 'claude-global',
    branch: 'decision-inbox',
    pageUrl: 'https://i-am-mr-butler.github.io/mr-butler-control-plane/',
    senderPath: 'alerts/sender.json',
    devicesPath: 'alerts/devices',
    apiBase: 'https://api.github.com',
    machines: Object.freeze(['PC', 'Mac']),
    pollMs: 10000,
    hiddenPollMs: 60000,
    staleMs: 1200000,
    switchShownMs: 600000,
    keyName: 'crew-board-key',
    seenName: 'crew-board-seen',
    hiddenName: 'crew-board-hidden-repos',
  });
});
