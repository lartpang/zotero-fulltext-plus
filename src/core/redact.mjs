// Redaction for the plugin's own log lines (pure).
//
// A URL in a log line is reduced to "scheme://host" and, when it had a path, a query string or a fragment,
// "/…" after the host. Nothing of the path or query survives: signed links (X-Amz-Signature, sig, Expires ...),
// tokens inside the path, e-mail addresses and search titles never reach the debug output. E-mail addresses that
// appear anywhere else in the text are replaced as well.

const URL_IN_TEXT = /\b(https?|ftp):\/\/(?:[^\s/?#@"'<>]*@)?([A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(:\d+)?([/?#][^\s"'<>]*)?/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

/**
 * @param {string} s URL or message text
 * @returns {string} the text with every URL cut down to its host and every e-mail address masked
 */
export function redactURL(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(URL_IN_TEXT, (_m, scheme, host, port, rest) => {
      // punctuation that ends a sentence or closes a bracket after the URL stays in the text
      const tail = rest ? /[)\],.;:!?]*$/.exec(rest)[0] : '';
      const path = rest ? rest.slice(0, rest.length - tail.length) : '';
      return `${scheme.toLowerCase()}://${host.toLowerCase()}${port || ''}${path ? '/…' : ''}${tail}`;
    })
    .replace(EMAIL, '***@***');
}
