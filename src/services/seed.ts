// Dados de exemplo (clínica fictícia) para conhecer o app. Podem ser apagados em Ajustes.
import { getApp } from '../store/store';
import { addDays, toYMD } from '../lib/dates';
import { nowISO } from '../lib/util';
import { msg } from './joe';

function withCpfDigits(base9: string) {
  const d = base9.split('').map(Number);
  const calc = (arr: number[]) => {
    const s = arr.reduce((a, n, i) => a + n * (arr.length + 1 - i), 0);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  d.push(calc(d));
  d.push(calc(d));
  return d.join('');
}

export function loadExampleData() {
  const app = getApp();
  const today = new Date();
  const ymd = (n: number) => toYMD(addDays(today, n));
  const monthDay = (monthsAgo: number, day: number) => toYMD(new Date(today.getFullYear(), today.getMonth() - monthsAgo, day));

  app.setCompany({
    name: 'Vitta Odontologia Ltda', tradeName: 'Clínica Vitta', segment: 'Clínica odontológica (estética e implantes)',
    cnpj: '11222333000181', inscricaoMunicipal: '12345678', city: 'São Paulo', uf: 'SP', ibgeCode: '3550308',
    regime: 'simples', phone: '(11) 98888-7777', email: 'contato@clinicavitta.com.br', owner: 'Dra. Carla Mendes',
    instagram: '@clinicavitta', address: 'Rua Augusta, 1500 — Consolação, São Paulo/SP', openHour: '08:00', closeHour: '19:00', workDays: [1, 2, 3, 4, 5, 6],
  });
  app.patch({
    brand: { handle: '@clinicavitta', tone: 'Sofisticado, acolhedor e técnico, sem exageros', audience: 'Adultos de 25 a 55 anos, classe A/B, zona central de SP', avoid: 'Rosto de pacientes sem autorização; preços no feed', defaultLook: 'cinema' },
    openingBalance: 42000,
  });

  const svc1 = app.addService({ name: 'Consulta de avaliação', nationalCode: '041201', lc116Item: '4.12', cnae: '8630504', issRate: 2, description: 'Consulta odontológica de avaliação clínica.', defaultValue: 250 });
  const svc2 = app.addService({ name: 'Limpeza e profilaxia', nationalCode: '041201', lc116Item: '4.12', cnae: '8630504', issRate: 2, description: 'Procedimento de limpeza e profilaxia dental.', defaultValue: 380 });
  const svc3 = app.addService({ name: 'Clareamento dental', nationalCode: '041201', lc116Item: '4.12', cnae: '8630504', issRate: 2, description: 'Clareamento dental de consultório — sessão.', defaultValue: 1200 });

  const people = [
    ['Mariana Alves Costa', '123456789', 'mariana.costa@email.com'],
    ['Rafael Souza Lima', '987654321', 'rafael.lima@email.com'],
    ['Beatriz Nogueira', '456123789', 'bia.nogueira@email.com'],
    ['Lucas Ferreira Prado', '321654987', ''],
    ['Fernanda Rocha', '159753486', 'fe.rocha@email.com'],
  ];
  const custIds = people.map(([name, base, email]) =>
    app.addCustomer({ name, document: withCpfDigits(base), email, cep: '01310100', street: 'Av. Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', uf: 'SP', ibgeCode: '3550308' }),
  );
  const sales: [number, string, number, number][] = [
    [0, svc1, 250, 0], [1, svc2, 380, 0], [2, svc3, 1200, 0], [3, svc1, 250, 0], [4, svc2, 380, 0], [0, svc2, 380, -1], [2, svc1, 250, -1],
  ];
  for (const [ci, sv, amount, day] of sales) {
    const s = getApp().services.find((x) => x.id === sv)!;
    app.addSale({ customerId: custIds[ci], serviceId: sv, amount, date: ymd(day), description: s.description });
  }

  // Finanças
  const txs: Parameters<typeof app.addTransactions>[0] = [
    { type: 'despesa', description: 'Aluguel da sala', category: 'Aluguel', amount: 6500, date: monthDay(6, 5), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Salários da equipe', category: 'Folha de pagamento', amount: 16800, date: monthDay(6, 5), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Sistema da clínica', category: 'Software e assinaturas', amount: 390, date: monthDay(6, 10), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Energia e internet', category: 'Água, luz e internet', amount: 1150, date: monthDay(6, 15), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Anúncios no Instagram', category: 'Marketing', amount: 2500, date: monthDay(6, 1), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Contabilidade', category: 'Serviços profissionais', amount: 850, date: monthDay(6, 10), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
    { type: 'despesa', description: 'Materiais odontológicos', category: 'Fornecedores', amount: 4200, date: monthDay(6, 20), recurrence: 'mensal', status: 'pago', source: 'exemplo' },
  ];
  const revenue = [46200, 49800, 47100, 52600, 55300, 58900];
  revenue.forEach((v, i) => {
    const m = 5 - i;
    txs.push({ type: 'receita', description: 'Atendimentos do mês', category: 'Vendas de serviços', amount: v, date: monthDay(m, 28 > today.getDate() && m === 0 ? Math.max(1, today.getDate()) : 28), recurrence: 'unica', status: 'pago', source: 'exemplo' });
    txs.push({ type: 'despesa', description: 'Simples Nacional (DAS)', category: 'Impostos', amount: Math.round(v * 0.112), date: monthDay(m, 20), recurrence: 'unica', status: m === 0 ? 'pendente' : 'pago', source: 'exemplo' });
  });
  app.addTransactions(txs);
  app.addCharge({ customer: 'Rafael Souza Lima', phone: '11977776666', description: 'Parcela 2/3 — implante', amount: 1800, due: ymd(-4), status: 'atrasada' });
  app.addCharge({ customer: 'Beatriz Nogueira', phone: '11966665555', description: 'Clareamento — saldo', amount: 600, due: ymd(3), status: 'aberta' });
  app.addCharge({ customer: 'Mariana Alves Costa', phone: '11955554444', description: 'Manutenção ortodôntica', amount: 320, due: ymd(-12), status: 'paga' });

  // Lex
  app.bookMeeting({ title: 'Avaliação — lentes de contato dental', date: ymd(1), time: '10:00', durationMin: 60, contactName: 'Paula Martins', phone: '11944443333', source: 'joe', notes: 'Veio pelo Instagram, interesse em lentes.' });
  app.bookMeeting({ title: 'Reunião com fornecedor de implantes', date: ymd(2), time: '15:00', durationMin: 45, source: 'manual' });
  app.addTask({ title: 'Renovar alvará da vigilância sanitária', due: ymd(5), status: 'todo', priority: 'alta' });
  app.addTask({ title: 'Conferir estoque de anestésicos', due: ymd(1), status: 'doing', priority: 'media' });
  app.addTask({ title: 'Enviar pesquisa de satisfação aos pacientes da semana', due: ymd(4), status: 'todo', priority: 'baixa' });
  app.addTask({ title: 'Calibrar autoclave', due: ymd(-1), status: 'done', priority: 'media' });

  // Joe
  const conv = {
    id: 'cv_exemplo', contactName: 'Paula Martins', phone: '11944443333', stage: 'reuniao' as const, summary: 'Quer lentes de contato dental; agendou avaliação.',
    interest: 'Lentes de contato dental', autopilot: true, unread: 0, updatedAt: nowISO(), needsHuman: false, channel: 'simulacao' as const,
    messages: [
      msg('cliente', 'Oi! Vi vocês no Instagram, queria saber sobre lente de contato nos dentes'),
      msg('agente', 'Olá, Paula! Aqui é o Joe, da Clínica Vitta. Que bom que chegou até a gente 😊 Você já fez alguma avaliação antes ou seria a primeira?'),
      msg('cliente', 'Primeira vez. Quanto custa mais ou menos?'),
      msg('agente', 'O valor depende de quantos dentes e do planejamento, por isso começamos com uma avaliação com a Dra. Carla. Tenho amanhã às 10h ou às 16h, qual fica melhor?'),
      msg('cliente', 'Amanhã às 10h'),
      msg('agente', 'Perfeito! Posso confirmar amanhã às 10h?'),
      msg('cliente', 'Pode sim'),
      msg('agente', 'Agendado, Paula! ✅ Amanhã às 10h, na Rua Augusta, 1500. Qualquer coisa é só me chamar por aqui.'),
    ],
  };
  app.upsertConversation(conv);

  // Sherlock
  const job = app.addJob({ title: 'Auxiliar de Saúde Bucal (ASB)', description: 'Apoio aos dentistas nos atendimentos, preparo e esterilização de materiais, organização do consultório.', requirements: 'Obrigatório: certificado de ASB e registro no CRO. Desejável: experiência em clínica de estética e implantes.', salary: 'R$ 2.400 + VT + VR', type: 'CLT', platforms: ['indeed', 'linkedin'], status: 'aberta' });
  app.addCandidate({ jobId: job, name: 'Juliana Prates', phone: '11933332222', email: 'ju.prates@email.com', source: 'Indeed', stage: 'entrevista', score: 86, summary: 'Experiência de 3 anos em clínica de implantes, CRO ativo.', resume: 'ASB com registro no CRO-SP, 3 anos em clínica de implantes e estética, esterilização, instrumentação.' });
  app.addCandidate({ jobId: job, name: 'Diego Santana', phone: '11922221111', email: 'diego.s@email.com', source: 'LinkedIn', stage: 'triagem', resume: 'Técnico em saúde bucal em formação, experiência em recepção de consultório.' });
  app.addCandidate({ jobId: job, name: 'Camila Teixeira', phone: '11911110000', email: 'camila.t@email.com', source: 'Indeed', stage: 'novo', resume: 'Auxiliar de saúde bucal com CRO, 1 ano em clínica popular, esterilização e organização.' });
  app.addEmployee({ name: 'Renata Gomes', role: 'Recepcionista', phone: '11990001111', email: 'renata@clinicavitta.com.br', admission: monthDay(14, 3), contract: 'CLT', active: true, notes: '' });
  app.addEmployee({ name: 'Dr. André Pires', role: 'Dentista implantodontista', phone: '11990002222', email: 'andre@clinicavitta.com.br', admission: monthDay(30, 1), contract: 'PJ', active: true, notes: '' });
  app.addEmployee({ name: 'Sônia Lima', role: 'ASB', phone: '11990003333', email: '', admission: monthDay(8, 10), contract: 'CLT', active: true, notes: '' });

  // Treinamentos de exemplo (texto)
  app.addTraining('joe', { title: 'Como atender', transcript: 'Joe, sempre chame o paciente pelo nome, seja acolhedor e nunca passe preço de tratamento pelo WhatsApp: ofereça a avaliação com a Dra. Carla, que custa 250 reais e é abatida do tratamento. Avaliações duram uma hora.', durationSec: 0, active: true });
  app.addTraining('hamilton', { title: 'Regras das notas', transcript: 'Hamilton, todo atendimento pago gera nota no fim do dia. A descrição deve ter o nome do procedimento. Não temos ISS retido.', durationSec: 0, active: true });

  app.log('system', 'Dados de exemplo da Clínica Vitta carregados.');
}
