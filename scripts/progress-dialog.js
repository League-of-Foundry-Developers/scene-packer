/**
 * Show a DialogV2 whose content can be replaced while it stays open.
 * @param {string} title
 * @param {string} content
 * @param {Function} [onClose] - Called when Close is pressed.
 * @return {{setContent: function(string): void, close: function(): Promise}}
 */
export function progressDialog(title, content, onClose = () => {}) {
  const dialog = new foundry.applications.api.DialogV2({
    window: {title},
    content,
    buttons: [{action: 'ok', icon: 'fas fa-check', label: 'Close', default: true, callback: onClose}],
  });
  dialog.render({force: true});
  return {
    // DialogV2 options are frozen, so update the rendered content directly.
    setContent(html) {
      const el = dialog.element?.querySelector('.dialog-content');
      if (el) {
        el.innerHTML = html;
      }
    },
    close: () => dialog.close(),
  };
}
