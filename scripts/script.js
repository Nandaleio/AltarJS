/** GLUE LIBS TOGETHER **/
lucide.createIcons();

const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.nodeType === 1) {
        lucide.createIcons();
      }
    }
  }
});

observer.observe(document.body, { childList: true, subtree: true });