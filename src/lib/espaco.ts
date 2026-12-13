// Espaço do cliente da revenda (/c/<id>/): tudo que fica guardado no aparelho ganha um nome próprio,
// para não misturar com o app da revenda nem com outro cliente aberto no mesmo navegador.
export const ESPACO = (typeof location !== 'undefined' ? location.pathname.match(/\/c\/([a-z0-9]{8,32})\//)?.[1] : undefined) ?? '';
export const chave = (k: string) => (ESPACO ? `${k}@${ESPACO}` : k);
