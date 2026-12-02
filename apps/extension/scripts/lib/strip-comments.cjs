/**
 * Dependency-free comment stripper for the static import scanners
 * (`check-architecture.cjs`, `check-orphan-tests.cjs`).
 *
 * It must not touch string/template contents: import specifiers can contain
 * `//` (URLs) and tests pin strings with comment-like text. Comments become
 * spaces/newlines so tokens do not merge.
 */
function stripComments(code) {
  let out = '';
  let state = 'normal';
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (state === 'line-comment') {
      if (ch === '\n') {
        out += '\n';
        state = 'normal';
      }
      continue;
    }
    if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        out += '  ';
        i++;
        state = 'normal';
      } else out += ch === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      out += ch;
      if (ch === '\\') {
        if (i + 1 < code.length) out += code[++i];
      } else if (
        (state === 'single' && ch === "'") ||
        (state === 'double' && ch === '"') ||
        (state === 'template' && ch === '`')
      ) {
        state = 'normal';
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      out += '  ';
      i++;
      state = 'line-comment';
    } else if (ch === '/' && next === '*') {
      out += '  ';
      i++;
      state = 'block-comment';
    } else {
      out += ch;
      if (ch === "'") state = 'single';
      else if (ch === '"') state = 'double';
      else if (ch === '`') state = 'template';
    }
  }
  return out;
}

module.exports = { stripComments };
