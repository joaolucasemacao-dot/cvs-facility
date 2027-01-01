import { ATENDIMENTO_PADRAO, lerAtendimento, type ConfigAtendimento } from '../lib/atendimento';
import { guardarNomes, type Nomes } from '../lib/nomes';
import { arrumar } from '../lib/arrumar';
import { chave } from '../lib/espaco';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardarSemTravar } from './guardar';
import type { AgentId } from '../agents/registry';
import type {
  Activity, AdvisorMessage, Approval, Brand, CalendarEvent, Candidate, Charge, AjustesFerramentas, Economia, Company, Conversation, Employee,
  FiscalCustomer, FiscalService, HamiltonConfig, IntegrationId, IntegrationState, Invoice, Job, LegalDoc,
  PendingSale, Post, Settings, Task, TrainingItem, Transaction, Produto, ComentarioIG, CanaisJoe,
  AvisoJoe, EsperaAgenda, RotinaJoe } from './types';
import { nowISO, uid, plural } from '../lib/util';
import { lerRotina, ROTINA_PADRAO } from '../lib/rotinaJoe';
import { checkBooking, freeSlots as freeSlotsOf } from '../lib/schedule';

/** Todos os agentes no Haiku 5.5 por padrão (o mais econômico). Dá para trocar em Ajustes. */
export const DEFAULT_MODEL = 'claude-haiku-5-5';

export const emptyCompany: Company = {
  name: '', tradeName: '', segment: '', cnpj: '', inscricaoMunicipal: '', city: '', uf: '', ibgeCode: '',
  regime: 'simples', phone: '', email: '', owner: '', instagram: '', address: '',
  openHour: '08:00', closeHour: '18:00', workDays: [1, 2, 3, 4, 5],
};

const emptyIntegrations = (): Record<IntegrationId, IntegrationState> => ({
  connector: { status: 'desconectado', fields: {} },
  voz: { status: 'desconectado', fields: {} },
  claude: { status: 'desconectado', fields: {} },
  whatsapp: { status: 'desconectado', fields: {} },
  instagram: { status: 'desconectado', fields: {} },
  muse: { status: 'desconectado', fields: {} },
  imagens: { status: 'desconectado', fields: {} },
  calendar: { status: 'desconectado', fields: {} },
  nfse: { status: 'desconectado', fields: {} },
  jobs: { status: 'desconectado', fields: {} },
  bank: { status: 'desconectado', fields: {} },
});

const emptyTraining = (): Record<AgentId, TrainingItem[]> => ({
  joe: [], mac: [], finn: [], op: [], harvey: [], sherlock: [], hamilton: [], espiao: [],
});

export const defaultHamilton: HamiltonConfig = {
  mode: 'manual',
  environment: 'homologacao',
  provider: 'simulador',
  series: '1',
  nextNumber: 1,
  approvalsRequired: 10,
  approvedCount: 0,
  showReformTaxes: true,
  cbsRate: 0.9,
  ibsRate: 0.1,
};

export interface AppState {
  company: Company;
  settings: Settings;
  integrations: Record<IntegrationId, IntegrationState>;
  training: Record<AgentId, TrainingItem[]>;
  activity: Activity[];
  approvals: Approval[];
  // Joe
  conversations: Conversation[];
  // Lex
  events: CalendarEvent[];
  tasks: Task[];
  // Milton
  transactions: Transaction[];
  charges: Charge[];
  openingBalance: number;
  // Ferramentas
  economias: Economia[];
  ferramentas: AjustesFerramentas;
  // Jesse
  posts: Post[];
  brand: Brand;
  // Harvey
  documents: LegalDoc[];
  harveyChat: AdvisorMessage[];
  /** conversa do dono com cada agente (perguntas e respostas faladas) */
  teamChat: Partial<Record<AgentId, AdvisorMessage[]>>;
  // Sherlock
  jobs: Job[];
  candidates: Candidate[];
  employees: Employee[];
  // Hamilton
  hamilton: HamiltonConfig;
  customers: FiscalCustomer[];
  services: FiscalService[];
  sales: PendingSale[];
  invoices: Invoice[];

  // ações genéricas
  patch: (p: Partial<AppState>) => void;
  setCompany: (p: Partial<Company>) => void;
  setSettings: (p: Partial<Settings>) => void;
  setIntegration: (id: IntegrationId, p: Partial<IntegrationState>) => void;
  log: (agent: Activity['agent'], text: string, link?: string) => void;
  addTraining: (agent: AgentId, item: Omit<TrainingItem, 'id' | 'createdAt'>) => void;
  updateTraining: (agent: AgentId, id: string, p: Partial<TrainingItem>) => void;
  removeTraining: (agent: AgentId, id: string) => void;
  addApproval: (a: Omit<Approval, 'id' | 'createdAt' | 'status'>) => string;
  setApprovalStatus: (id: string, status: Approval['status']) => void;

  // Joe
  upsertConversation: (c: Conversation) => void;
  removeConversation: (id: string) => void;
  // Lex
  freeSlots: (ymd: string, durationMin?: number) => string[];
  bookMeeting: (input: {
    title: string; date: string; time: string; durationMin: number; contactName?: string; phone?: string;
    notes?: string; source: CalendarEvent['source']; conversationId?: string;
  }) => { ok: true; event: CalendarEvent } | { ok: false; reason: string; alternatives: string[] };
  updateEvent: (id: string, p: Partial<CalendarEvent>) => void;
  removeEvent: (id: string) => void;
  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => void;
  updateTask: (id: string, p: Partial<Task>) => void;
  removeTask: (id: string) => void;
  // Milton
  addTransactions: (txs: Omit<Transaction, 'id' | 'createdAt'>[]) => void;
  updateTransaction: (id: string, p: Partial<Transaction>) => void;
  removeTransaction: (id: string) => void;
  addCharge: (c: Omit<Charge, 'id' | 'createdAt'>) => Charge;
  setFerramentas: (p: Partial<AjustesFerramentas>) => void;
  economizou: (e: Omit<Economia, 'id' | 'at'>) => void;
  updateCharge: (id: string, p: Partial<Charge>) => void;
  removeCharge: (id: string) => void;
  // Jesse
  addPosts: (p: Post[]) => void;
  updatePost: (id: string, p: Partial<Post>) => void;
  removePost: (id: string) => void;
  // Harvey
  addDocument: (d: Omit<LegalDoc, 'id' | 'uploadedAt'>) => void;
  updateDocument: (id: string, p: Partial<LegalDoc>) => void;
  removeDocument: (id: string) => void;
  // Sherlock
  addJob: (j: Omit<Job, 'id' | 'createdAt'>) => string;
  updateJob: (id: string, p: Partial<Job>) => void;
  removeJob: (id: string) => void;
  addCandidate: (c: Omit<Candidate, 'id' | 'createdAt'>) => void;
  updateCandidate: (id: string, p: Partial<Candidate>) => void;
  removeCandidate: (id: string) => void;
  addEmployee: (e: Omit<Employee, 'id'>) => void;
  updateEmployee: (id: string, p: Partial<Employee>) => void;
  removeEmployee: (id: string) => void;
  // Hamilton
  setHamilton: (p: Partial<HamiltonConfig>) => void;
  addCustomer: (c: Omit<FiscalCustomer, 'id' | 'createdAt'>) => string;
  updateCustomer: (id: string, p: Partial<FiscalCustomer>) => void;
  removeCustomer: (id: string) => void;
  addService: (s: Omit<FiscalService, 'id'>) => string;
  updateService: (id: string, p: Partial<FiscalService>) => void;
  removeService: (id: string) => void;
  addSale: (s: Omit<PendingSale, 'id' | 'createdAt'>) => string;
  updateSale: (id: string, p: Partial<PendingSale>) => void;
  removeSale: (id: string) => void;
  upsertInvoice: (inv: Invoice) => void;
  /** só rascunhos: nota enviada ao emissor nunca é apagada (cancelamento é outra operação) */
  removeInvoice: (id: string) => void;

  // catálogo e canais do Joe
  produtos: Produto[];
  comentarios: ComentarioIG[];
  canaisJoe: CanaisJoe;
  rotinaJoe: RotinaJoe;
  /** contas dos meses das conversas que já foram para o arquivo do servidor */
  joeGuardado?: import('../lib/resultado').Guardado;
  esperaAgenda: EsperaAgenda[];
  avisosJoe: AvisoJoe[];
  /** nomes que o dono deu para os agentes */
  nomes: Nomes;
  /** ficha da empresa e o jeito de atender */
  atendimento: ConfigAtendimento;
  upsertProduto: (p: Produto) => void;
  removeProduto: (id: string) => void;

  resetAll: () => void;
}

/** valores de fábrica dos blocos únicos: cobrem o que faltar em dados antigos ou estragados */
export const PADROES = { company: emptyCompany, hamilton: defaultHamilton, brand: { handle: '', tone: 'Profissional, acolhedor e confiante', audience: '', avoid: '' } } as unknown as Record<string, Record<string, unknown>>;

const initialData = () => ({
  company: { ...emptyCompany },
  settings: { anthropicKey: '', model: DEFAULT_MODEL, onboarded: false, effort: 'medium' as const },
  integrations: emptyIntegrations(),
  training: emptyTraining(),
  activity: [] as Activity[],
  approvals: [] as Approval[],
  conversations: [] as Conversation[],
  events: [] as CalendarEvent[],
  tasks: [] as Task[],
  transactions: [] as Transaction[],
  charges: [] as Charge[],
  economias: [] as Economia[],
  ferramentas: {} as AjustesFerramentas,
  openingBalance: 0,
  posts: [] as Post[],
  brand: { handle: '', tone: 'Profissional, acolhedor e confiante', audience: '', avoid: '', defaultLook: 'cinema' as const },
  documents: [] as LegalDoc[],
  harveyChat: [] as AdvisorMessage[],
  teamChat: {} as Partial<Record<AgentId, AdvisorMessage[]>>,
  jobs: [] as Job[],
  candidates: [] as Candidate[],
  employees: [] as Employee[],
  hamilton: { ...defaultHamilton },
  customers: [] as FiscalCustomer[],
  services: [] as FiscalService[],
  sales: [] as PendingSale[],
  invoices: [] as Invoice[],
  produtos: [] as Produto[],
  comentarios: [] as ComentarioIG[],
  canaisJoe: { whatsapp: true, instagramDm: true, comentarios: true, respostaPrivada: true, retomar: true } as CanaisJoe,
  rotinaJoe: ROTINA_PADRAO as RotinaJoe,
  esperaAgenda: [] as EsperaAgenda[],
  avisosJoe: [] as AvisoJoe[],
  nomes: {} as Nomes,
  atendimento: { ...ATENDIMENTO_PADRAO } as ConfigAtendimento,
});


export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      ...initialData(),

      patch: (p) => set(p),
      setCompany: (p) => set((s) => ({ company: { ...s.company, ...p } })),
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      setIntegration: (id, p) =>
        set((s) => ({ integrations: { ...s.integrations, [id]: { ...s.integrations[id], ...p } } })),
      log: (agent, text, link) =>
        set((s) => ({ activity: [{ id: uid('a_'), agent, text: plural(text), link, at: nowISO() }, ...s.activity].slice(0, 300) })),

      addTraining: (agent, item) =>
        set((s) => ({
          training: { ...s.training, [agent]: [{ ...item, id: uid('t_'), createdAt: nowISO() }, ...(s.training[agent] ?? [])] },
        })),
      updateTraining: (agent, id, p) =>
        set((s) => ({ training: { ...s.training, [agent]: (s.training[agent] ?? []).map((t) => (t.id === id ? { ...t, ...p } : t)) } })),
      removeTraining: (agent, id) =>
        set((s) => ({ training: { ...s.training, [agent]: (s.training[agent] ?? []).filter((t) => t.id !== id) } })),

      addApproval: (a) => {
        const id = uid('ap_');
        set((s) => ({ approvals: [{ ...a, id, status: 'pendente', createdAt: nowISO() }, ...s.approvals] }));
        return id;
      },
      setApprovalStatus: (id, status) =>
        set((s) => ({ approvals: s.approvals.map((a) => (a.id === id ? { ...a, status, decidedAt: nowISO() } : a)) })),

      // ---------------- Joe ----------------
      upsertConversation: (c) =>
        set((s) => {
          const exists = s.conversations.some((x) => x.id === c.id);
          const list = exists ? s.conversations.map((x) => (x.id === c.id ? c : x)) : [c, ...s.conversations];
          return { conversations: [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) };
        }),
      removeConversation: (id) => set((s) => ({ conversations: s.conversations.filter((c) => c.id !== id) })),
      upsertProduto: (p) => set((s) => ({ produtos: s.produtos.some((x) => x.id === p.id) ? s.produtos.map((x) => (x.id === p.id ? p : x)) : [p, ...s.produtos] })),
      removeProduto: (id) => set((s) => ({ produtos: s.produtos.filter((x) => x.id !== id) })),

      // ---------------- Lex ----------------
      freeSlots: (ymd, durationMin = 60) => {
        const { company, events } = get();
        return freeSlotsOf(company, events, ymd, durationMin);
      },

      bookMeeting: (input) => {
        const { company, events } = get();
        const check = checkBooking(company, events, input.date, input.time, input.durationMin);
        if (!check.ok) return check;
        const event: CalendarEvent = {
          id: uid('e_'),
          title: input.title,
          start: check.start,
          durationMin: input.durationMin,
          contactName: input.contactName,
          phone: input.phone,
          notes: input.notes,
          source: input.source,
          conversationId: input.conversationId,
          status: 'confirmado',
          createdAt: nowISO(),
        };
        set((s) => ({ events: [...s.events, event].sort((a, b) => a.start.localeCompare(b.start)) }));
        return { ok: true, event };
      },
      updateEvent: (id, p) => set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, ...p } : e)) })),
      removeEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),
      addTask: (t) => set((s) => ({ tasks: [{ ...t, id: uid('k_'), createdAt: nowISO() }, ...s.tasks] })),
      updateTask: (id, p) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...p } : t)) })),
      removeTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),

      // ---------------- Milton ----------------
      addTransactions: (txs) =>
        set((s) => ({
          transactions: [...txs.map((t) => ({ ...t, id: uid('x_'), createdAt: nowISO() })), ...s.transactions],
        })),
      updateTransaction: (id, p) =>
        set((s) => ({ transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...p } : t)) })),
      removeTransaction: (id) => set((s) => ({ transactions: s.transactions.filter((t) => t.id !== id) })),
      addCharge: (c) => { const n = { ...c, id: uid('c_'), createdAt: nowISO() }; set((s) => ({ charges: [n, ...s.charges] })); return n; },
      setFerramentas: (p) => set((s) => ({ ferramentas: { ...s.ferramentas, ...p } })),
      economizou: (e) => set((s) => ({ economias: [{ ...e, id: uid('ec_'), at: nowISO() }, ...s.economias.filter((x) => !(e.mensal && x.mensal && (x.chave ? x.chave === e.chave : x.titulo.toLowerCase() === e.titulo.toLowerCase())))] })),
      updateCharge: (id, p) => set((s) => ({ charges: s.charges.map((c) => (c.id === id ? { ...c, ...p } : c)) })),
      removeCharge: (id) => set((s) => ({ charges: s.charges.filter((c) => c.id !== id) })),

      // ---------------- Jesse ----------------
      addPosts: (p) => set((s) => ({ posts: [...p, ...s.posts] })),
      updatePost: (id, p) => set((s) => ({ posts: s.posts.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      removePost: (id) => set((s) => ({ posts: s.posts.filter((x) => x.id !== id) })),

      // ---------------- Harvey ----------------
      addDocument: (d) => set((s) => ({ documents: [{ ...d, id: uid('d_'), uploadedAt: nowISO() }, ...s.documents] })),
      updateDocument: (id, p) => set((s) => ({ documents: s.documents.map((d) => (d.id === id ? { ...d, ...p } : d)) })),
      removeDocument: (id) => set((s) => ({ documents: s.documents.filter((d) => d.id !== id) })),

      // ---------------- Sherlock ----------------
      addJob: (j) => {
        const id = uid('j_');
        set((s) => ({ jobs: [{ ...j, id, createdAt: nowISO() }, ...s.jobs] }));
        return id;
      },
      updateJob: (id, p) => set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) })),
      removeJob: (id) =>
        set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id), candidates: s.candidates.filter((c) => c.jobId !== id) })),
      addCandidate: (c) => set((s) => ({ candidates: [{ ...c, id: uid('p_'), createdAt: nowISO() }, ...s.candidates] })),
      updateCandidate: (id, p) => set((s) => ({ candidates: s.candidates.map((c) => (c.id === id ? { ...c, ...p } : c)) })),
      removeCandidate: (id) => set((s) => ({ candidates: s.candidates.filter((c) => c.id !== id) })),
      addEmployee: (e) => set((s) => ({ employees: [{ ...e, id: uid('f_') }, ...s.employees] })),
      updateEmployee: (id, p) => set((s) => ({ employees: s.employees.map((e) => (e.id === id ? { ...e, ...p } : e)) })),
      removeEmployee: (id) => set((s) => ({ employees: s.employees.filter((e) => e.id !== id) })),

      // ---------------- Hamilton ----------------
      setHamilton: (p) => set((s) => ({ hamilton: { ...s.hamilton, ...p } })),
      addCustomer: (c) => {
        const id = uid('cu_');
        set((s) => ({ customers: [{ ...c, id, createdAt: nowISO() }, ...s.customers] }));
        return id;
      },
      updateCustomer: (id, p) => set((s) => ({ customers: s.customers.map((c) => (c.id === id ? { ...c, ...p } : c)) })),
      removeCustomer: (id) => set((s) => ({ customers: s.customers.filter((c) => c.id !== id) })),
      addService: (sv) => {
        const id = uid('sv_');
        set((s) => ({ services: [...s.services, { ...sv, id }] }));
        return id;
      },
      updateService: (id, p) => set((s) => ({ services: s.services.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      removeService: (id) => set((s) => ({ services: s.services.filter((x) => x.id !== id) })),
      addSale: (sale) => { const id = uid('sa_'); set((s) => ({ sales: [{ ...sale, id, createdAt: nowISO() }, ...s.sales] })); return id; },
      updateSale: (id, p) => set((s) => ({ sales: s.sales.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      removeSale: (id) => set((s) => ({ sales: s.sales.filter((x) => x.id !== id) })),
      removeInvoice: (id) => set((s) => ({ invoices: s.invoices.filter((i) => i.id !== id || !(i.status === 'rascunho' || i.status === 'rejeitada')) })),
      upsertInvoice: (inv) =>
        set((s) => {
          const exists = s.invoices.some((x) => x.id === inv.id);
          return { invoices: exists ? s.invoices.map((x) => (x.id === inv.id ? inv : x)) : [inv, ...s.invoices] };
        }),

      resetAll: () => set({ ...initialData() }),
    }),
    {
      name: chave('cvs-facility-v1'),
      version: 2,
      // v2: todos os agentes passam para o Haiku 5.5 (pedido do dono para gastar menos)
      migrate: (persisted, version) => {
        const p = (persisted || {}) as Partial<AppState>;
        if (version < 2 && p.settings) p.settings = { ...p.settings, model: DEFAULT_MODEL, modeloJoe: '' };
        return p as AppState;
      },
      storage: guardarSemTravar<AppState>(),
      partialize: (s) => {
        // funções não são persistidas
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(s)) if (typeof v !== 'function') out[k] = v;
        return out as unknown as AppState;
      },
      merge: (persisted, current) => {
        const p = arrumar((persisted || {}) as Record<string, unknown>, PADROES) as Partial<AppState>;
        return {
          ...current,
          ...p,
          company: { ...current.company, ...(p.company || {}) },
          settings: { ...current.settings, ...(p.settings || {}) },
          integrations: { ...current.integrations, ...(p.integrations || {}) },
          training: { ...current.training, ...(p.training || {}) },
          canaisJoe: { ...current.canaisJoe, ...(p.canaisJoe || {}) },
          rotinaJoe: lerRotina(p.rotinaJoe),
          atendimento: lerAtendimento(p.atendimento),
          hamilton: { ...current.hamilton, ...(p.hamilton || {}) },
          brand: { ...current.brand, ...(p.brand || {}) },
        };
      },
    },
  ),
);

export const getApp = () => useApp.getState();
export const hasAI = () => Boolean(getApp().settings.anthropicKey.trim());

// os nomes ficam à mão para as telas (e já valem na próxima abertura, antes de carregar tudo)
guardarNomes(useApp.getState().nomes ?? {});
useApp.subscribe((s, a) => { if (s.nomes !== a.nomes) guardarNomes(s.nomes ?? {}); });
