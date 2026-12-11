# Hamilton — agente fiscal (auditoria e estado atual)

## Onde está

| Parte | Arquivo |
|---|---|
| Identidade e instruções da IA | `src/agents/prompts.ts` (`HAMILTON_PROMPT`), `src/agents/registry.ts` |
| Motor fiscal: validação, impostos, idempotência, modos, emissão, cancelamento, conferência | `src/services/hamilton.ts` |
| Ferramentas na conversa | `src/services/acoesChat.ts` (`case 'hamilton'`), `src/services/agentchat.ts` |
| Tela (Emitir, Notas, Clientes, Serviços, Treinar) | `src/pages/agents/Hamilton.tsx` |
| Aprovações (modos Manual e Supervisionado) | `src/services/approvals.ts`, `src/pages/Approvals.tsx` |
| Dados (clientes, serviços, vendas, notas, configuração) | `src/store/types.ts`, `src/store/store.ts` |
| Integração real com o emissor (Focus NFe, NFS-e padrão nacional) | `server/nfse.ts` |
| Credenciais (criptografadas no servidor) | `server/credenciais.ts`, `server/config.ts` |
| Configuração na tela Conexões | `src/services/integrations.ts` (`id: 'nfse'`) |
| Testes | `tests/server/nfse.test.ts` |

## O que funciona

- **Validação antes de qualquer envio**:
  - CNPJ, IBGE e inscrição municipal do prestador;
  - CPF/CNPJ e e-mail do tomador;
  - código de tributação nacional e item da LC 116;
  - ISS entre 2% e 5%, valores e casas decimais;
  - descrição, competência, duplicidade e limite do MEI.
- **Emissão pela Focus NFe** (`/v2/nfsen`):
  - consulta a referência antes de emitir, para nunca emitir duas vezes;
  - espera a prefeitura responder;
  - mostra o erro com o código, a mensagem e a correção sugerida.
- **Retorno conferido na documentação oficial da Focus NFe** (NFSe Nacional): número, código de verificação, `url` (portal nacional), `url_danfse` (PDF oficial) e `caminho_xml_nota_fiscal`.
  - O XML é baixado pelo servidor, porque exige o token, que nunca vai para o celular.
- **Cancelamento** (`DELETE /v2/nfsen/{ref}` com justificativa): só aparece como cancelada depois que o emissor confirma.
- **Conferência automática** de notas presas em "transmitindo", resolvida pela referência no emissor.
- **Modos de trabalho:**
  - Manual: cada nota precisa da sua aprovação.
  - Supervisionado: o lote inteiro vai para uma única aprovação.
  - Automático: só é liberado depois de N aprovações.
- **Conversa com ferramentas reais**:
  - `consultar_notas`: por período, situação, cliente e número;
  - `explicar_nota`: diz o que corrigir, em linguagem simples;
  - `pendencias_fiscais`;
  - `preparar_nota`: cria um rascunho e não envia nada;
  - `emitir_nota`: só depois de o dono dizer que pode e confirmar na tela; a resposta é o retorno real do emissor.
- **Teste de conexão real** em Conexões: o servidor consulta a Focus NFe com o token. Se ela responder 404 (nota inexistente), o token foi aceito; se responder 401 ou 403, foi recusado.
- **Histórico fiscal (auditoria)** no servidor (`GET /api/nfse/historico`): registra emissões e cancelamentos com o resultado, sem dados sensíveis.
- **Simulador honesto**: sem emissor conectado, a nota sai como **"Simulação"** (número `SIM-…`), com faixa "não foi enviada à prefeitura". Ela não entra no faturamento, não lança receita no Milton e não pode ser "cancelada".

## Segurança e multiempresa

- **Separação entre empresas:** cada empresa tem o seu servidor (CVS Connector), com banco, token e credenciais próprios. Uma empresa não tem como chegar ao servidor de outra.
- **Credenciais:** o token da Focus NFe fica no servidor, criptografado (AES-256-GCM). Ele nunca volta ao app, não aparece no log e não chega à IA.
- **Certificado digital A1:** fica no painel da Focus NFe, nunca no servidor nem no celular.

## O que ainda falta (depende de você ou de contrato)

1. **Token da Focus NFe e certificado A1 da empresa.** Sem eles, nenhuma nota real pode ser emitida (o app avisa e só simula).
2. **Usuários e permissões dentro da mesma empresa** (ex.: funcionária que só consulta). Hoje quem tem o token do servidor tem acesso total. É o próximo passo para várias pessoas usarem a mesma empresa.
3. **NF-e e NFC-e (nota de produto).** Não implementadas. O Hamilton diz isso se alguém pedir.
4. **Campos que alguns municípios exigem.** Vão em `FOCUS_CAMPOS_EXTRAS`, conforme o contador indicar.
5. **Teste em homologação com a conta real da Focus.** Aqui foi testado com uma Focus simulada, então não declaro a integração real como funcionando antes desse teste.
