// Celular ou computador? No celular a memória é pouca: motores pesados (vozes de 110 MB, reconhecimento de fala grande) travam ou fecham a página.
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent ?? '';
export const IPHONE = /iphone|ipad|ipod/i.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const CELULAR = IPHONE || /android|mobile/i.test(ua);
