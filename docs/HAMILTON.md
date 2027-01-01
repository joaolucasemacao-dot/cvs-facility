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
| O que falta emitir (junta vendas, cobranças e banco) | `src/lib/notas.ts` |
| Lista nacional de serviços e CBS/IBS | `src/lib/servicosNota.ts`, `src/lib/servicosNota.json` |
| Botão "Resolver todas as notas" | `src/pages/agents/HamiltonResolver.tsx` |
| Testes | `tests/notas.test.ts`, `tests/server/nfse.test.ts`, `tests/server/nfseLote.test.ts` (emissor exigente em `emissorFalso.ts`) |

## Resolver todas as notas (janeiro de 2027)

1. **Junta** vendas, cobranças que o Joe recebeu e entradas do extrato do Milton, sem repetir o mesmo dinheiro.
2. **Pergunta** só o que falta, uma coisa por vez: nome, CPF, o que foi feito. Aceita "não quis dar o CPF".
3. **Envia o lote** para `POST /api/nfse/lote`. A fila fica no servidor: continua com o app fechado, respeita o limite de 100 pedidos por minuto da Focus, espera se a internet cair e avisa no celular quando termina.
4. **Conserta sozinho** o que é regra da cidade (inscrição municipal proibida, alíquota exigida ou proibida, CBS/IBS, CEP de pessoa física) e guarda para as próximas. Nunca muda valor, cliente ou serviço.

A nota segue o leiaute 1.02 do Sistema Nacional NFS-e (dezembro de 2026): os campos foram validados no esquema XSD oficial e as regras do Anexo I viraram testes. Fontes das tabelas em `docs/skills.md`.

## O que funciona

- **Validação antes de qualquer envio**:
  - CNPJ, IBGE e inscrição municipal do prestador;
  - CPF/CNPJ e e-mail do tomador;
  - código de tributação nacional e item da LC 116;
  - código do serviço que existe na lista nacional; ISS entre 2% e 5% fora do Simples; valores e casas decimais;
  - endereço completo quando o cliente tem CNPJ;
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

## Acessos e permissões (por empresa)

O dono cria um acesso para cada pessoa em Ajustes › Acessos da equipe, e cada pessoa tem a própria senha (`cvsu_…`). O servidor guarda só o hash da senha e decide o que cada papel pode fazer em `server/usuarios.ts`:

| Papel | Pode | Não pode |
|---|---|---|
| Dono | tudo | — |
| Fiscal | usar o app, emitir e cancelar notas | mexer em chaves e acessos |
| Equipe | usar o app no dia a dia | emitir ou cancelar notas, chaves, acessos |
| Consulta (ex.: contador) | ver notas, documentos e relatórios, conversar | alterar qualquer coisa |

O histórico fiscal (`GET /api/nfse/historico`) registra quem emitiu, cancelou ou enviou por e-mail. Remover um acesso invalida a senha na hora.

## Outros recursos
- **Enviar por e-mail**: o emissor reenvia o PDF e o XML (Focus: `POST /v2/nfsen/{ref}/email`, até 10 e-mails).
- **Campos que a prefeitura exige** (`FOCUS_CAMPOS_EXTRAS`): agora dá para colar pelo app em Conexões › Emissor de notas. O JSON é validado antes de salvar.
- **Checklist "Pronto para emitir de verdade"** na aba Emitir: servidor, token, CNPJ, IBGE, inscrição municipal, códigos dos serviços e o teste em homologação. Tudo é calculado a partir dos dados reais.

## Segurança e multiempresa

- **Separação entre empresas:** cada empresa tem o seu servidor (CVS Connector), com banco, token e credenciais próprios. Uma empresa não tem como chegar ao servidor de outra.
- **Credenciais:** o token da Focus NFe fica no servidor, criptografado (AES-256-GCM). Ele nunca volta ao app, não aparece no log e não chega à IA.
- **Certificado digital A1:** fica no painel da Focus NFe, nunca no servidor nem no celular.

## O que ainda falta (depende de você ou de contrato)

1. **Token da Focus NFe e certificado A1 da empresa.** Sem eles, nenhuma nota real pode ser emitida (o app avisa e só simula).
2. **NF-e e NFC-e (nota de produto).** Não implementadas. O Hamilton diz isso se alguém pedir.
3. **Campos que alguns municípios exigem.** Você cola em Conexões, conforme o contador indicar.
4. **Teste em homologação com a conta real da Focus.** Aqui foi testado com um emissor de mentira que aplica as regras oficiais, então não declaro a integração real como funcionando antes desse teste.
