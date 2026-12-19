// Runs inside the opaque document. The parent resolves only package entries
// and handles external links on a user gesture.
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  const href = link?.getAttribute('href');
  if (
    event.defaultPrevented ||
    !href ||
    /^(#|blob:|data:|javascript:)/i.test(href)
  )
    return;
  event.preventDefault();
  parent.postMessage({ type: 'drive-link', href }, '*');
});
