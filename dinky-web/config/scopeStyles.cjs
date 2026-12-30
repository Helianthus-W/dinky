// Scope compiled application/vendor CSS without changing animation keyframes.
module.exports = () => ({
  postcssPlugin: 'dinky-micro-scope',
  Once(root) {
    root.walkRules((rule) => {
      let parent = rule.parent;
      while (parent) {
        if (parent.type === 'atrule' && /keyframes$/i.test(parent.name)) return;
        parent = parent.parent;
      }
      rule.selectors = rule.selectors.map((selector) => {
        const normalized = selector
          .replace(/(^|[\s>+~,(])(?:html|body|:root|#root)(?=$|[\s>+~.#:[,)])/g, '$1#dinky-root')
          .replace(/#dinky-root(?:\s+#dinky-root)+/g, '#dinky-root');
        return normalized.includes('#dinky-root') ? normalized : `#dinky-root ${normalized}`;
      });
    });
  },
});
module.exports.postcss = true;
