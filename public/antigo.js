// Para iPhones e navegadores antigos (iOS 15 a 16.3): eles não conhecem o "olhar para trás" das buscas de texto
// e, sem isto, o aplicativo inteiro ficaria em branco. Em aparelho novo este arquivo não faz nada.
(function (g) {
  if (!Object.hasOwn) Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  [Array, String].forEach(function (C) { if (!C.prototype.at) Object.defineProperty(C.prototype, 'at', { configurable: true, writable: true, value: function (n) { n = Math.trunc(n) || 0; return this[n < 0 ? this.length + n : n]; } }); });
  if (!String.prototype.replaceAll) Object.defineProperty(String.prototype, 'replaceAll', { configurable: true, writable: true, value: function (a, b) { return a instanceof RegExp ? this.replace(a, b) : this.split(a).join(typeof b === 'function' ? b(a) : b); } });
  if (!g.structuredClone) g.structuredClone = function (x) { return x === undefined ? x : JSON.parse(JSON.stringify(x)); };
  var tem = true; try { new RegExp('(?<=a)b'); } catch (e) { tem = false; }
  if (tem && !g.__rxForcar) return;

  // Método exato: antes de cada letra do texto entra um sinal dizendo quais condições valem naquele ponto
  // ("tem ponto final antes?", "começa palavra aqui?"). A busca é reescrita para ler sinal + letra.
  var BASE = 0xE300, LIMPA = /[\uE300-\uE3FF]/g, F = '[\uE300-\uE3FF]';
  function traduzir(src, fl) {
    var conds = [], out = '', i = 0, u = /u/.test(fl), multi = /m/.test(fl);
    function cond(x) { conds.push(x); return '\u0000' + (conds.length - 1) + '\u0000'; }
    while (i < src.length) {
      var c = src[i], r = src.slice(i), m;
      if (c === '(') {
        if ((m = /^\(\?<([=!])/.exec(r))) {
          var n = 1, j = i + 4, k = false;
          for (; j < src.length && n; j++) { var d = src[j]; if (d === '\\') { j++; continue; } if (k) { if (d === ']') k = false; continue; } if (d === '[') k = true; else if (d === '(') n++; else if (d === ')') n--; }
          var dentro = src.slice(i + 4, j - 1), sim = m[1] === '=', re = new RegExp('(?:' + dentro + ')$', fl.replace(/[gymd]/g, '')), todo = dentro.indexOf('^') >= 0;
          out += cond((function (re, sim, todo) { return function (t, p) { return re.test(t.slice(todo ? 0 : Math.max(0, p - 120), p)) === sim; }; })(re, sim, todo));
          i = j; continue;
        }
        m = /^\((?:\?(?:[:=!]|<[^>]+>))?/.exec(r); out += m[0]; i += m[0].length; continue;
      }
      if (c === ')' || c === '|') { out += c; i++; continue; }
      if (c === '*' || c === '+' || c === '?') { out += c; i++; continue; }
      if (c === '{' && (m = /^\{\d+(?:,\d*)?\}/.exec(r))) { out += m[0]; i += m[0].length; continue; }
      if (c === '^') { out += cond(function (t, p) { return p === 0 || (multi && t[p - 1] === '\n'); }); i++; continue; }
      if (c === '$') { out += cond(function (t, p) { return p === t.length || (multi && t[p] === '\n'); }); i++; continue; }
      if (c === '\\' && /^\\[bB]/.test(r)) { out += cond((function (quer) { return function (t, p) { return (/\w/.test(t[p - 1] || '') !== /\w/.test(t[p] || '')) === quer; }; })(r[1] === 'b')); i += 2; continue; }
      m = c === '[' ? /^\[(?:\\[\s\S]|[^\]\\])*\]/.exec(r) : c === '\\' ? /^\\(?:[pPu]\{[^}]*\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|c[A-Za-z]|[\s\S])/.exec(r) : u && r.codePointAt(0) > 0xffff ? [r.slice(0, 2)] : [c];
      out += '(?:' + F + m[0] + ')'; i += m[0].length;
    }
    return { conds: conds, src: '(?=' + F + ')(?:' + out.replace(/\u0000(\d+)\u0000/g, function (_x, q) { var l = ''; for (var v = 0; v < (1 << conds.length); v++) if (v & (1 << +q)) l += String.fromCharCode(BASE + v); return '(?=[' + l + '])'; }) + ')' };
  }
  var pronto = new Map();
  class Rx extends RegExp {
    constructor(s, f) {
      var src = s instanceof Rx ? s.__s : s instanceof RegExp ? s.source : String(s), fl = f === undefined ? (s instanceof RegExp ? s.flags : '') : f, chave = fl + '/' + src, a = pronto.get(chave);
      super('', fl);
      if (!a) { a = traduzir(src, fl); a.re = new RegExp(a.src, fl.replace(/[gyd]/g, '') + (/y/.test(fl) ? 'y' : 'g')); a.texto = null; pronto.set(chave, a); }
      Object.defineProperties(this, { __s: { value: src }, __a: { value: a } });
    }
    exec(t) {
      t = String(t);
      var a = this.__a, anda = this.global || this.sticky, de = anda ? this.lastIndex : 0;
      if (a.texto !== t) {
        var sai = '', ida = [], volta = [], p = 0;
        for (;;) {
          var v = 0; for (var q = 0; q < a.conds.length; q++) if (a.conds[q](t, p)) v |= 1 << q;
          var l = p < t.length ? (this.unicode ? String.fromCodePoint(t.codePointAt(p)) : t[p]) : '';
          for (var z = 0; z < (l.length || 1); z++) ida[p + z] = sai.length; // no meio de um emoji vale o começo dele
          volta[sai.length] = p; sai += String.fromCharCode(BASE + v) + l;
          if (p >= t.length) break; p += l.length;
        }
        a.texto = t; a.sai = sai; a.ida = ida; a.volta = volta;
      }
      var m = null; if (de <= t.length) { a.re.lastIndex = a.ida[de]; m = a.re.exec(a.sai); }
      if (!m) { if (anda) this.lastIndex = 0; return null; }
      var tira = function (x) { return x === undefined ? x : x.replace(LIMPA, ''); }, r = Array.prototype.map.call(m, tira);
      r.index = a.volta[m.index]; r.input = t; r.groups = undefined;
      if (m.groups) { r.groups = {}; Object.keys(m.groups).forEach(function (k) { r.groups[k] = tira(m.groups[k]); }); }
      if (anda) this.lastIndex = r.index + r[0].length;
      return r;
    }
  }
  g.__rx = function (s, f) { return s.indexOf('(?<=') < 0 && s.indexOf('(?<!') < 0 ? new RegExp(s, f) : new Rx(s, f); };
})(typeof globalThis !== 'undefined' ? globalThis : self);
